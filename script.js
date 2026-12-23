// --- 1. THREE.JS SETUP ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000005);

const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
const DEFAULT_SOLAR_CAM_Z = isMobile ? 520 : 450;
const DEFAULT_SOLAR_TILT_X = -0.55;
const FOCUS_CAM_DISTANCE = 70;
const FOCUS_TRANSITION_SPEED = 0.045;
const FOCUS_ACTIVE_THRESHOLD = 0.01;
const SATURN_RING_TILT = 26.7 * Math.PI / 180;
const SATURN_TILT_COS = Math.cos(SATURN_RING_TILT);
const SATURN_TILT_SIN = Math.sin(SATURN_RING_TILT);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 4000);
camera.position.z = DEFAULT_SOLAR_CAM_Z;

const maxPixelRatio = isMobile ? 1.5 : 2;
const renderer = new THREE.WebGLRenderer({ antialias: !isMobile, alpha: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio));
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

// --- POST-PROCESSING (CONSTANT, SUBTLE BLOOM FOR SUN & BRIGHT STARS ONLY) ---
const renderScene = new THREE.RenderPass(scene, camera);
const bloomPass = new THREE.UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.34, // strength — gentle glow so planets stay crisp and true-colored
    0.25, // radius
    0.92  // threshold — planets stay <= 0.88 so only Sun & mega stars bloom
);
const composer = new THREE.EffectComposer(renderer);
composer.addPass(renderScene);
composer.addPass(bloomPass);

// --- UI ELEMENT REFERENCES ---
const planetNameEl = document.getElementById('planet-name');
const viewSubtitleEl = document.getElementById('view-subtitle');
const loadingEl = document.getElementById('loading');
const dismissLoadingBtn = document.getElementById('dismiss-loading');
const gestureIndicatorEl = document.getElementById('gesture-indicator');
const cameraStatusEl = document.getElementById('camera-status');
const cameraToggleBtn = document.getElementById('camera-toggle');
const resetBtn = document.getElementById('reset-btn');
const helpToggleBtn = document.getElementById('help-toggle');
const helpPanelEl = document.getElementById('help-panel');
const planetNavEl = document.getElementById('planet-nav');
const videoElement = document.getElementById('webcam');
const webcamOverlay = document.getElementById('webcam-overlay');
const overlayCtx = webcamOverlay ? webcamOverlay.getContext('2d') : null;

let gestureTimer = null;
function showGestureIndicator(label, durationMs = 1100) {
    gestureIndicatorEl.textContent = label;
    gestureIndicatorEl.classList.add('visible');
    clearTimeout(gestureTimer);
    gestureTimer = setTimeout(() => {
        gestureIndicatorEl.classList.remove('visible');
    }, durationMs);
}

function hideLoadingOverlay() {
    loadingEl.classList.add('hidden');
}

function setCameraStatus(text) {
    if (!text) {
        cameraStatusEl.textContent = '';
        cameraStatusEl.classList.remove('visible');
        return;
    }
    cameraStatusEl.textContent = text;
    cameraStatusEl.classList.add('visible');
}

function computeProjScale() {
    const pr = Math.min(window.devicePixelRatio, maxPixelRatio);
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    return (window.innerHeight * pr) / (2.0 * Math.tan(fovRad * 0.5));
}

// --- 2. DUAL-LAYER PARTICLE SYSTEM ---
// Desktop: 130,000 particles · Mobile: 85,000 particles (full planet/moon detail, lighter belts/stars)
// Layer A: bodyPoints (NormalBlending + Z-buffer)
//   Planets, Sun, Saturn's rings, and moons.
//   True non-washed-out colors, front hemisphere cleanly occludes back hemisphere,
//   constant world-space particle sizes — NEVER changes while zooming or not zooming.
// Layer B: glowPoints (AdditiveBlending)
//   Belts, wandering stars, and spectral-color-preserving twinkling starfield.
const PARTICLE_COUNT = isMobile ? 85000 : 130000;
const BODY_CAPACITY = 115000;
const GLOW_CAPACITY = 80000;

const sharedUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio, maxPixelRatio) },
    uProjScale: { value: computeProjScale() }
};

// --- Layer A: Celestial Body Particles (Accurate Colors & Spherical Shape) ---
const bodyGeometry = new THREE.BufferGeometry();
const bodyPositions = new Float32Array(BODY_CAPACITY * 3);
const bodyColors = new Float32Array(BODY_CAPACITY * 3);
const bodyLocalOffsets = new Float32Array(BODY_CAPACITY * 3);
const bodyLocalNormals = new Float32Array(BODY_CAPACITY * 3);
const bodyNormals = new Float32Array(BODY_CAPACITY * 3);
const bodySizes = new Float32Array(BODY_CAPACITY);
const bodyBaseAngles = new Float32Array(BODY_CAPACITY);
const bodyBaseRadii = new Float32Array(BODY_CAPACITY);
const bodyIds = new Int8Array(BODY_CAPACITY);
bodyIds.fill(-1);

bodyGeometry.setAttribute('position', new THREE.BufferAttribute(bodyPositions, 3));
bodyGeometry.setAttribute('color', new THREE.BufferAttribute(bodyColors, 3));
bodyGeometry.setAttribute('aNormal', new THREE.BufferAttribute(bodyNormals, 3));
bodyGeometry.setAttribute('size', new THREE.BufferAttribute(bodySizes, 1));

const bodyMaterial = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    vertexShader: `
        attribute float size;
        attribute vec3 aNormal;

        uniform float uPixelRatio;
        uniform float uProjScale;

        varying vec3 vColor;
        varying float vShade;

        void main() {
            vColor = color;

            // Gentle view-space limb darkening for accurate 3D spherical shape.
            // Particles with zero normal (Sun & Saturn's rings) stay evenly lit.
            if (dot(aNormal, aNormal) > 0.01) {
                vec3 nView = normalize(normalMatrix * aNormal);
                float facing = max(nView.z, 0.0);
                vShade = 0.56 + 0.44 * sqrt(facing);
            } else {
                vShade = 1.0;
            }

            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            float dist = max(1.0, -mvPosition.z);
            // World-space diameter projection — particle proportions relative to the
            // planet stay constant at every zoom level (no blobbing, no gaps).
            gl_PointSize = clamp(size * uProjScale / dist, 1.35 * uPixelRatio, 40.0 * uPixelRatio);
            gl_Position = projectionMatrix * mvPosition;
        }
    `,
    fragmentShader: `
        varying vec3 vColor;
        varying float vShade;

        void main() {
            vec2 uv = gl_PointCoord - vec2(0.5);
            float r = length(uv) * 2.0;
            // Clean circular disc so Z-buffer occlusion gives crisp true-colored spheres
            if (r > 0.86) discard;
            float edge = 1.0 - smoothstep(0.62, 0.86, r);
            if (edge < 0.35) discard;
            gl_FragColor = vec4(vColor * vShade, 1.0);
        }
    `,
    vertexColors: true,
    transparent: false,
    depthTest: true,
    depthWrite: true,
    blending: THREE.NormalBlending
});

// --- Layer B: Stars, Wandering Stars & Belts (Additive Glow) ---
const glowGeometry = new THREE.BufferGeometry();
const glowPositions = new Float32Array(GLOW_CAPACITY * 3);
const glowColors = new Float32Array(GLOW_CAPACITY * 3);
const glowLocalOffsets = new Float32Array(GLOW_CAPACITY * 3);
const glowSizes = new Float32Array(GLOW_CAPACITY);
const glowKinds = new Float32Array(GLOW_CAPACITY); // 0=static, 1=twinkle star, 2=wandering star
const glowPhases = new Float32Array(GLOW_CAPACITY);
const glowBaseAngles = new Float32Array(GLOW_CAPACITY);
const glowBaseRadii = new Float32Array(GLOW_CAPACITY);
const glowIds = new Int8Array(GLOW_CAPACITY);
glowIds.fill(-1);

glowGeometry.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
glowGeometry.setAttribute('color', new THREE.BufferAttribute(glowColors, 3));
glowGeometry.setAttribute('size', new THREE.BufferAttribute(glowSizes, 1));
glowGeometry.setAttribute('aKind', new THREE.BufferAttribute(glowKinds, 1));
glowGeometry.setAttribute('aPhase', new THREE.BufferAttribute(glowPhases, 1));

const glowMaterial = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    vertexShader: `
        attribute float size;
        attribute float aKind;
        attribute float aPhase;

        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uProjScale;

        varying vec3 vColor;

        void main() {
            float bright = 1.0;
            if (aKind > 0.5 && aKind < 1.5) {
                float s1 = 1.8 + mod(aPhase, 7.0) * 0.42;
                float s2 = 2.7 + mod(aPhase, 5.0) * 0.58;
                bright = 0.72 + sin(uTime * s1 + aPhase) * 0.18 + sin(uTime * s2 + aPhase * 0.7) * 0.10;
            } else if (aKind > 1.5) {
                bright = 0.8 + sin(uTime * 3.0 + aPhase) * 0.2;
            }
            vColor = color * bright;

            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            float dist = max(1.0, -mvPosition.z);
            gl_PointSize = clamp(size * uProjScale / dist, 1.15 * uPixelRatio, 24.0 * uPixelRatio);
            gl_Position = projectionMatrix * mvPosition;
        }
    `,
    fragmentShader: `
        varying vec3 vColor;

        void main() {
            vec2 uv = gl_PointCoord - vec2(0.5);
            float r = length(uv) * 2.0;
            if (r > 1.0) discard;
            float core = exp(-r * r * 12.0) * 0.65;
            float halo = exp(-r * r * 3.5) * 0.42;
            float edge = 1.0 - smoothstep(0.75, 1.0, r);
            float alpha = clamp((core + halo) * edge, 0.0, 1.0) * 0.92;
            gl_FragColor = vec4(vColor, alpha);
        }
    `,
    vertexColors: true,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
});

// Unified container group so orbits, planets, moons, and stars rotate together
const particleSystem = new THREE.Group();
const bodyPoints = new THREE.Points(bodyGeometry, bodyMaterial);
const glowPoints = new THREE.Points(glowGeometry, glowMaterial);
particleSystem.add(glowPoints);
particleSystem.add(bodyPoints);
scene.add(particleSystem);

const orbitLinesGroup = new THREE.Group();
particleSystem.add(orbitLinesGroup);

const moonOrbitLinesGroup = new THREE.Group();
particleSystem.add(moonOrbitLinesGroup);

let activeBodyCount = 0;
let activeGlowCount = 0;

window.addEventListener('resize', () => {
    const pixelRatio = Math.min(window.devicePixelRatio, maxPixelRatio);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(pixelRatio);
    composer.setSize(window.innerWidth, window.innerHeight);
    sharedUniforms.uPixelRatio.value = pixelRatio;
    sharedUniforms.uProjScale.value = computeProjScale();
});

// --- 3. SOLAR SYSTEM BODY DATA (TRUE ASTRONOMICAL COLORS) ---
const BODIES = [
    { name: 'Sun', orbitR: 0, r: 14, speed: 0, inc: 0, accent: '#ffaa44', clrs: [0xffcc33, 0xffaa00, 0xff8800, 0xffe066] },
    { name: 'Mercury', orbitR: 36, r: 2.5, speed: 0.48, inc: 0.122, accent: '#c4b59f', clrs: [0x918a82, 0x7b756e, 0xa8a199, 0x67615a] },
    { name: 'Venus', orbitR: 60, r: 3.6, speed: 0.35, inc: 0.059, accent: '#f0cf86', clrs: [0xe3c382, 0xd4aa63, 0xebd3a2, 0xc49a52] },
    { name: 'Earth', orbitR: 86, r: 4.2, speed: 0.30, inc: 0, accent: '#5aa9ff', clrs: [0x154d96, 0x1e60b0, 0x2e7d3b, 0x6b9ad6] },
    { name: 'Mars', orbitR: 115, r: 3.1, speed: 0.24, inc: 0.032, accent: '#ef7156', clrs: [0xc45131, 0xa44026, 0xd46a45, 0x873522] },
    { name: 'Jupiter', orbitR: 190, r: 10.5, speed: 0.13, inc: 0.023, accent: '#e3b278', clrs: [0xd4b996, 0xbd8452, 0x9c6139, 0xe0ccb0] },
    { name: 'Saturn', orbitR: 255, r: 8.5, speed: 0.10, inc: 0.044, accent: '#f2dfad', clrs: [0xd8c390, 0xc7af78, 0xe2d0a3, 0xb89f68], hasRings: true, ringClrs: [0xdcc9a2, 0xc4ae82, 0x9f8b67] },
    { name: 'Uranus', orbitR: 325, r: 5.6, speed: 0.07, inc: 0.014, accent: '#62e0f5', clrs: [0x5cc4d6, 0x72d1e0, 0x4db5c9, 0x80dae6] },
    { name: 'Neptune', orbitR: 395, r: 5.4, speed: 0.05, inc: 0.032, accent: '#6590ff', clrs: [0x2e5cd1, 0x3b6ee0, 0x244ab5, 0x4c7ee8] }
];

const BODY_BUDGETS = [12000, 2500, 2800, 3500, 2200, 8500, 8000, 4500, 4000];
const bodyPosX = new Float32Array(BODIES.length);
const bodyPosY = new Float32Array(BODIES.length);
const bodyPosZ = new Float32Array(BODIES.length);
const bodyCosA = new Float32Array(BODIES.length);
const bodySinA = new Float32Array(BODIES.length);

const ASTEROID_BUDGET = isMobile ? 7000 : 14000;
const KUIPER_BUDGET = isMobile ? 5000 : 10000;
const SCATTERED_BUDGET = isMobile ? 1200 : 2500;
const WANDERING_STAR_COUNT = 60;

// Maps BODIES index (0-8) -> PLANET_VIEWS index (Moon occupies index 5)
const BODY_TO_PLANET_VIEW = [1, 2, 3, 4, 6, 7, 8, 9, 10];

const SOLAR_SYSTEM_MOONS = [
    // Earth
    { parentIdx: 3, bodyId: -6, orbitR: 10.0, r: 1.2, orbitSpeed: 0.04, spinSpeed: 0.02, budget: 400, colors: [0xbab6ae, 0xa29e96, 0xcac6be, 0x8c877f] },
    // Mars
    { parentIdx: 4, bodyId: -7, orbitR: 7.0, r: 0.60, orbitSpeed: 0.08, spinSpeed: 0.05, budget: 200, colors: [0x8c7860, 0x73624f, 0x99846c, 0x615344] },
    { parentIdx: 4, bodyId: -8, orbitR: 10.0, r: 0.48, orbitSpeed: 0.03, spinSpeed: 0.03, budget: 150, colors: [0x9a8975, 0xa89580, 0x8d7d6b, 0xb0a090] },
    // Jupiter
    { parentIdx: 5, bodyId: -9, orbitR: 19.5, r: 1.3, orbitSpeed: 0.10, spinSpeed: 0.06, budget: 350, colors: [0xd9bc45, 0xc98b2c, 0xe6d470, 0xaa641c] },
    { parentIdx: 5, bodyId: -10, orbitR: 25.0, r: 1.1, orbitSpeed: 0.06, spinSpeed: 0.04, budget: 320, colors: [0xd9d2c5, 0xc4b090, 0xe0dbd0, 0xb5a48a] },
    { parentIdx: 5, bodyId: -11, orbitR: 32.0, r: 1.55, orbitSpeed: 0.04, spinSpeed: 0.035, budget: 450, colors: [0x998c7c, 0xaba090, 0x7d7060, 0xbab0a2] },
    { parentIdx: 5, bodyId: -12, orbitR: 39.0, r: 1.45, orbitSpeed: 0.025, spinSpeed: 0.025, budget: 380, colors: [0x6b5d50, 0x7a6d5f, 0x5c4f42, 0x8a7d6f] },
    // Saturn
    { parentIdx: 6, bodyId: -19, orbitR: 24.0, r: 0.65, orbitSpeed: 0.12, spinSpeed: 0.05, budget: 220, colors: [0xc0bdb8, 0xadaaa5, 0xceccc8, 0x9b9892] },
    { parentIdx: 6, bodyId: -14, orbitR: 27.0, r: 0.75, orbitSpeed: 0.08, spinSpeed: 0.045, budget: 280, colors: [0xdbe3ea, 0xcdd8e3, 0xe2e8ee, 0xc2d0de] },
    { parentIdx: 6, bodyId: -18, orbitR: 30.0, r: 0.82, orbitSpeed: 0.06, spinSpeed: 0.04, budget: 260, colors: [0xd4d2ce, 0xc8c5c0, 0xdfddd8, 0xbcb9b4] },
    { parentIdx: 6, bodyId: -17, orbitR: 34.0, r: 0.85, orbitSpeed: 0.05, spinSpeed: 0.04, budget: 270, colors: [0xcac7c2, 0xbab7b2, 0xd8d5d0, 0xa8a5a0] },
    { parentIdx: 6, bodyId: -15, orbitR: 38.0, r: 1.02, orbitSpeed: 0.035, spinSpeed: 0.035, budget: 320, colors: [0xc0bdb8, 0xb2afaa, 0xceccc8, 0xa09d98] },
    { parentIdx: 6, bodyId: -13, orbitR: 48.0, r: 1.55, orbitSpeed: 0.025, spinSpeed: 0.03, budget: 500, colors: [0xc98438, 0xb8732a, 0xd6964c, 0xa66320] },
    { parentIdx: 6, bodyId: -16, orbitR: 62.0, r: 0.98, orbitSpeed: 0.015, spinSpeed: 0.02, budget: 300, colors: [0x423830, 0x332b24, 0xc9c4bc, 0xb8b2aa] },
    // Uranus
    { parentIdx: 7, bodyId: -20, orbitR: 12.5, r: 0.68, orbitSpeed: 0.10, spinSpeed: 0.05, budget: 240, colors: [0x9a8f82, 0x8a7e72, 0xa89e92, 0x786c60] },
    { parentIdx: 7, bodyId: -21, orbitR: 17.5, r: 1.15, orbitSpeed: 0.07, spinSpeed: 0.04, budget: 340, colors: [0xbab4ac, 0xc8c2ba, 0xa8a29a, 0x9c968e] },
    { parentIdx: 7, bodyId: -22, orbitR: 22.5, r: 1.15, orbitSpeed: 0.05, spinSpeed: 0.03, budget: 340, colors: [0x58534c, 0x656058, 0x4b4640, 0x706b62] },
    { parentIdx: 7, bodyId: -23, orbitR: 28.0, r: 1.55, orbitSpeed: 0.035, spinSpeed: 0.035, budget: 450, colors: [0x9c8f84, 0x8c7f74, 0xaba094, 0x7d7066] },
    { parentIdx: 7, bodyId: -24, orbitR: 36.5, r: 1.48, orbitSpeed: 0.025, spinSpeed: 0.025, budget: 420, colors: [0x786b66, 0x695d58, 0x887a74, 0x5c504b] },
    // Neptune
    { parentIdx: 8, bodyId: -32, orbitR: 13.0, r: 0.65, orbitSpeed: 0.22, spinSpeed: 0.11, budget: 190, colors: [0x888684, 0x949290, 0x7c7a78, 0xa09e9c] },
    { parentIdx: 8, bodyId: -31, orbitR: 15.5, r: 0.68, orbitSpeed: 0.20, spinSpeed: 0.10, budget: 200, colors: [0x8c8a88, 0x969492, 0x807e7c, 0xa2a09e] },
    { parentIdx: 8, bodyId: -29, orbitR: 18.0, r: 0.72, orbitSpeed: 0.18, spinSpeed: 0.09, budget: 220, colors: [0x908e8c, 0x9a9896, 0x848280, 0xa6a4a2] },
    { parentIdx: 8, bodyId: -30, orbitR: 20.0, r: 0.70, orbitSpeed: 0.14, spinSpeed: 0.07, budget: 210, colors: [0x8e8c8a, 0x989694, 0x82807e, 0xa4a2a0] },
    { parentIdx: 8, bodyId: -28, orbitR: 23.0, r: 0.80, orbitSpeed: 0.15, spinSpeed: 0.08, budget: 240, colors: [0x949290, 0x9e9c9a, 0x888684, 0xaaaaaa] },
    { parentIdx: 8, bodyId: -25, orbitR: 28.0, r: 1.55, orbitSpeed: -0.04, spinSpeed: 0.04, budget: 500, colors: [0xd6bfb6, 0xc7ada2, 0xdfc9c0, 0xb89c90] },
    { parentIdx: 8, bodyId: -33, orbitR: 34.0, r: 0.48, orbitSpeed: 0.10, spinSpeed: 0.05, budget: 150, colors: [0x999795, 0xa3a19f, 0x8d8b89, 0xafadaa] },
    { parentIdx: 8, bodyId: -26, orbitR: 40.0, r: 1.25, orbitSpeed: 0.12, spinSpeed: 0.06, budget: 350, colors: [0x82807e, 0x8c8a88, 0x767472, 0x989694] },
    { parentIdx: 8, bodyId: -27, orbitR: 48.0, r: 0.76, orbitSpeed: 0.008, spinSpeed: 0.01, budget: 200, colors: [0x9e9c9a, 0x92908e, 0xa8a6a4, 0x868482] },
    { parentIdx: 8, bodyId: -34, orbitR: 57.0, r: 0.55, orbitSpeed: 0.005, spinSpeed: 0.006, budget: 160, colors: [0x908e8c, 0x9a9896, 0x868482, 0xa2a09e] },
    { parentIdx: 8, bodyId: -35, orbitR: 65.0, r: 0.52, orbitSpeed: 0.004, spinSpeed: 0.005, budget: 160, colors: [0x8e8c8a, 0x989694, 0x848280, 0xa09e9c] },
    { parentIdx: 8, bodyId: -36, orbitR: 74.0, r: 0.50, orbitSpeed: 0.005, spinSpeed: 0.006, budget: 150, colors: [0x8c8a88, 0x969492, 0x82807e, 0x9e9c9a] },
    { parentIdx: 8, bodyId: -37, orbitR: 82.0, r: 0.50, orbitSpeed: 0.003, spinSpeed: 0.004, budget: 150, colors: [0x8a8886, 0x949290, 0x807e7c, 0x9c9a98] },
    { parentIdx: 8, bodyId: -38, orbitR: 92.0, r: 0.52, orbitSpeed: 0.002, spinSpeed: 0.003, budget: 150, colors: [0x888684, 0x92908e, 0x7e7c7a, 0x9a9896] }
];

const orbitAngles = BODIES.map(() => Math.random() * Math.PI * 2);
const moonOrbitAnglesMap = {};
const moonDataByBodyId = {};
SOLAR_SYSTEM_MOONS.forEach((m) => {
    moonOrbitAnglesMap[m.bodyId] = Math.random() * Math.PI * 2;
    moonDataByBodyId[m.bodyId] = m;
});

// --- 4. INDIVIDUAL PLANET VIEW DATA ---
const PLANET_VIEWS = [
    { name: 'Solar System', isSolarSystem: true, accent: '#ffaa44' },
    { name: 'Sun', radius: 65, main: 0xff9900, second: 0xffcc33, third: 0xff5500, accent: '#ffaa44' },
    { name: 'Mercury', radius: 20, realMoonCount: 0, main: 0x8c847c, second: 0xa09890, third: 0x6b645c, accent: '#c4b59f' },
    { name: 'Venus', radius: 30, realMoonCount: 0, main: 0xdcb978, second: 0xc99c52, third: 0xebd3a2, accent: '#f0cf86' },
    {
        name: 'Earth', radius: 35, realMoonCount: 1, main: 0x1a5ca8, second: 0x2f7e3d, accent: '#5aa9ff',
        moons: [
            { name: 'Moon', orbitR: 85, r: 12.0, speed: 0.025, main: 0xb8b4aa, second: 0x8a8478, third: 0xcac6be, particles: 6000 }
        ]
    },
    { name: 'Moon', radius: 40, main: 0xb8b4aa, second: 0x8a8478, third: 0xcac6be, accent: '#d8d4cc' },
    {
        name: 'Mars', radius: 25, realMoonCount: 2, main: 0xc45131, second: 0xa64026, third: 0xd46a45, accent: '#ef7156',
        moons: [
            { name: 'Phobos', orbitR: 39, r: 3.0, speed: 0.08, main: 0x7d6c5a, second: 0x635545, third: 0x8f7d69, particles: 800 },
            { name: 'Deimos', orbitR: 56, r: 2.5, speed: 0.03, main: 0x8c7b67, second: 0x736452, third: 0x9c8b76, particles: 600 }
        ]
    },
    {
        name: 'Jupiter', radius: 60, realMoonCount: 115, main: 0xd4b692, second: 0xb87e4b, third: 0x995e37, accent: '#e3b278',
        moons: [
            { name: 'Io', orbitR: 93, r: 4.0, speed: 0.10, main: 0xd9bc45, second: 0xc98b2c, third: 0xe6d470, particles: 800 },
            { name: 'Europa', orbitR: 117, r: 3.3, speed: 0.06, main: 0xd9d2c5, second: 0xc4aa78, third: 0xe0d8c8, particles: 700 },
            { name: 'Ganymede', orbitR: 146, r: 4.6, speed: 0.04, main: 0x94897a, second: 0xb5aba0, third: 0x6e6254, particles: 900 },
            { name: 'Callisto', orbitR: 180, r: 4.2, speed: 0.025, main: 0x5c4e42, second: 0x6e5f52, third: 0x45382e, particles: 850 }
        ]
    },
    {
        name: 'Saturn', radius: 52, realMoonCount: 293, main: 0xd6c18d, second: 0xbda36b, hasRings: true, ringClr: 0xdcc89f, accent: '#f2dfad',
        moons: [
            { name: 'Mimas', orbitR: 144, r: 2.0, speed: 0.12, main: 0xc4c0b8, second: 0xb0aca4, third: 0xd2cec6, particles: 350 },
            { name: 'Enceladus', orbitR: 162, r: 2.4, speed: 0.08, main: 0xdbe3ea, second: 0xcdd8e3, third: 0xe2e8ee, particles: 400 },
            { name: 'Tethys', orbitR: 181, r: 2.7, speed: 0.06, main: 0xd4d0ca, second: 0xc4c0ba, third: 0xdedad4, particles: 450 },
            { name: 'Dione', orbitR: 203, r: 2.7, speed: 0.05, main: 0xcac6be, second: 0xb6b2aa, third: 0xd6d2ca, particles: 450 },
            { name: 'Rhea', orbitR: 226, r: 3.1, speed: 0.035, main: 0xc0bcb4, second: 0xb0aca4, third: 0xcecac2, particles: 550 },
            { name: 'Titan', orbitR: 267, r: 4.8, speed: 0.025, main: 0xc98438, second: 0xd6964c, third: 0xa66320, particles: 900 },
            { name: 'Iapetus', orbitR: 322, r: 3.0, speed: 0.015, main: 0x3b3129, second: 0xc9c2b8, third: 0x261f1a, particles: 500 }
        ]
    },
    {
        name: 'Uranus', radius: 42, realMoonCount: 29, main: 0x5cc4d6, second: 0x7ad6e3, third: 0x46b0c4, accent: '#62e0f5',
        moons: [
            { name: 'Miranda', orbitR: 70, r: 2.5, speed: 0.10, main: 0x908880, second: 0x756d65, third: 0xa8a098, particles: 450 },
            { name: 'Ariel', orbitR: 91, r: 3.5, speed: 0.07, main: 0xbab4ac, second: 0xc8c2ba, third: 0xa49e96, particles: 600 },
            { name: 'Umbriel', orbitR: 112, r: 3.5, speed: 0.05, main: 0x565149, second: 0x666058, third: 0x423d36, particles: 600 },
            { name: 'Titania', orbitR: 140, r: 4.5, speed: 0.035, main: 0x90837a, second: 0xa4968c, third: 0x786b62, particles: 750 },
            { name: 'Oberon', orbitR: 168, r: 4.2, speed: 0.025, main: 0x746660, second: 0x85756c, third: 0x5e524c, particles: 700 }
        ]
    },
    {
        name: 'Neptune', radius: 40, realMoonCount: 16, main: 0x2c59cf, second: 0x3f70e8, third: 0x1e40a8, accent: '#6590ff',
        moons: [
            { name: 'Naiad', orbitR: 60, r: 1.8, speed: 0.22, main: 0x828080, second: 0x929090, third: 0x747272, particles: 250 },
            { name: 'Thalassa', orbitR: 68, r: 1.9, speed: 0.20, main: 0x848282, second: 0x949292, third: 0x767474, particles: 250 },
            { name: 'Despina', orbitR: 78, r: 2.0, speed: 0.18, main: 0x868484, second: 0x969494, third: 0x787676, particles: 300 },
            { name: 'Galatea', orbitR: 88, r: 2.0, speed: 0.14, main: 0x858383, second: 0x959393, third: 0x777575, particles: 300 },
            { name: 'Larissa', orbitR: 100, r: 2.2, speed: 0.15, main: 0x8a8888, second: 0x9a9898, third: 0x7c7a7a, particles: 350 },
            { name: 'Hippocamp', orbitR: 114, r: 1.5, speed: 0.10, main: 0x807e7e, second: 0x908e8e, third: 0x727070, particles: 220 },
            { name: 'Proteus', orbitR: 131, r: 3.5, speed: 0.12, main: 0x828080, second: 0x929090, third: 0x747272, particles: 600 },
            { name: 'Triton', orbitR: 157, r: 4.5, speed: -0.04, main: 0xd6bfb6, second: 0xc7ada2, third: 0xdfc9c0, particles: 1000 },
            { name: 'Nereid', orbitR: 192, r: 2.5, speed: 0.008, main: 0x908c8c, second: 0xa09c9c, third: 0x807c7c, particles: 450 },
            { name: 'Halimede', orbitR: 228, r: 1.8, speed: 0.005, main: 0x8a8888, second: 0x9a9898, third: 0x7c7a7a, particles: 250 },
            { name: 'Sao', orbitR: 257, r: 1.8, speed: 0.004, main: 0x888686, second: 0x989696, third: 0x7a7878, particles: 250 },
            { name: 'Laomedeia', orbitR: 285, r: 1.5, speed: 0.005, main: 0x868484, second: 0x969494, third: 0x787676, particles: 220 },
            { name: 'Psamathe', orbitR: 314, r: 1.5, speed: 0.003, main: 0x848282, second: 0x949292, third: 0x767474, particles: 220 },
            { name: 'Neso', orbitR: 342, r: 1.8, speed: 0.002, main: 0x828080, second: 0x929090, third: 0x747272, particles: 250 }
        ]
    }
];

let planetViewMoonAngles = [];
let currentPlanetViewMoons = [];
let currentViewIndex = 0;
let isSolarSystemView = true;

// Build crisp inclined LineLoop orbits for the solar system
function buildSolarSystemOrbitLines() {
    const segments = 160;
    const lineMat = new THREE.LineBasicMaterial({
        color: 0x4b74b8,
        transparent: true,
        opacity: 0.34,
        depthWrite: false
    });

    for (let b = 1; b < BODIES.length; b++) {
        const body = BODIES[b];
        const incSin = Math.sin(body.inc || 0);
        const pts = [];
        for (let s = 0; s < segments; s++) {
            const a = (s / segments) * Math.PI * 2;
            pts.push(new THREE.Vector3(
                Math.cos(a) * body.orbitR,
                Math.sin(a) * body.orbitR * incSin,
                Math.sin(a) * body.orbitR
            ));
        }
        orbitLinesGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    }
}
buildSolarSystemOrbitLines();

let moonOrbitLineMat = null;
function rebuildMoonOrbitLines(moons) {
    while (moonOrbitLinesGroup.children.length > 0) {
        moonOrbitLinesGroup.children.pop().geometry.dispose();
    }
    if (moonOrbitLineMat) {
        moonOrbitLineMat.dispose();
        moonOrbitLineMat = null;
    }
    if (!moons || moons.length === 0) return;

    const segments = 128;
    moonOrbitLineMat = new THREE.LineBasicMaterial({
        color: 0x5c7db5,
        transparent: true,
        opacity: 0.32,
        depthWrite: false
    });
    for (const moon of moons) {
        const pts = [];
        for (let s = 0; s < segments; s++) {
            const a = (s / segments) * Math.PI * 2;
            pts.push(new THREE.Vector3(Math.cos(a) * moon.orbitR, 0, Math.sin(a) * moon.orbitR));
        }
        moonOrbitLinesGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), moonOrbitLineMat));
    }
}

// --- BUILD PLANET NAVIGATION BAR ---
const navButtons = [];
PLANET_VIEWS.forEach((view, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-pill';
    btn.textContent = view.name;
    btn.addEventListener('click', () => {
        if (idx === 0) resetCameraState(false);
        focusedPlanetIdx = -1;
        focusTransition = 0;
        switchView(idx);
    });
    planetNavEl.appendChild(btn);
    navButtons.push(btn);
});

function setTitleTheme(text, accentHex, subtitleText) {
    if (planetNameEl.textContent !== text) planetNameEl.textContent = text;
    if (accentHex) {
        planetNameEl.style.color = accentHex;
        planetNameEl.style.textShadow = `0 0 18px ${accentHex}88, 0 0 36px ${accentHex}40`;
    }
    if (subtitleText !== undefined && viewSubtitleEl.textContent !== subtitleText) {
        viewSubtitleEl.textContent = subtitleText;
    }
}

function updateActiveNavPill(activeIdx) {
    navButtons.forEach((btn, i) => btn.classList.toggle('active', i === activeIdx));
}

// --- PROCEDURAL SPHERE & SURFACE COLOR HELPERS ---
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

// Evenly distributed Fibonacci sphere point — gives accurate, uniform, crisp globes
function fibonacciSpherePoint(i, total, radius) {
    const y = 1 - (i / Math.max(1, total - 1)) * 2;
    const rAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const th = GOLDEN_ANGLE * i;
    const nx = Math.cos(th) * rAtY;
    const ny = y;
    const nz = Math.sin(th) * rAtY;
    const ph = Math.acos(Math.max(-1, Math.min(1, ny)));
    const lon = th % (Math.PI * 2);
    return {
        lx: nx * radius,
        ly: ny * radius,
        lz: nz * radius,
        nx, ny, nz,
        ph,
        th: lon < 0 ? lon + Math.PI * 2 : lon
    };
}

// Compute ideal world-space particle diameter for seamless coverage on a sphere
function sphereParticleSize(radius, count, coverage = 1.48) {
    const spacing = Math.sqrt((4 * Math.PI * radius * radius) / Math.max(1, count));
    return spacing * coverage;
}

function applyRealisticMoonColor(c, phi, theta) {
    const lat = phi;
    const lon = theta;

    const mare1 = Math.sin(lat * 2.5 + 0.8) * Math.cos(lon * 1.3 + 0.5);
    const mare2 = Math.sin(lat * 3.2 - 1.2) * Math.sin(lon * 2.1 - 0.3);
    const mare3 = Math.sin(lat * 1.8 + lon * 0.7) * 0.6;
    const mare4 = Math.cos(lat * 4.0 - 0.5) * Math.sin(lon * 1.5 + 1.0) * 0.4;
    const mareStrength = Math.max(0, (mare1 + mare2 * 0.8 + mare3 + mare4) * 0.35);
    const isMare = mareStrength > 0.18;

    const largeCrater = (Math.sin(lat * 15.3 + lon * 12.7) + Math.cos(lat * 9.1 - lon * 18.4)) > 1.6;
    const medCrater = (Math.sin(lat * 28.5 + lon * 22.3) + Math.cos(lat * 19.7 - lon * 31.2)) > 1.5;
    const smallCrater = Math.random() > 0.86;

    const ray1Dist = Math.hypot(lat - 2.6, lon - 4.2);
    const ray1Angle = Math.atan2(lat - 2.6, lon - 4.2);
    const isRay1 = ray1Dist > 0.15 && ray1Dist < 1.8 && Math.abs(Math.sin(ray1Angle * 6)) < 0.08;
    const ray1Center = ray1Dist < 0.15;

    const ray2Dist = Math.hypot(lat - 1.2, lon - 2.8);
    const ray2Angle = ray2Dist > 0 ? Math.atan2(lat - 1.2, lon - 2.8) : 0;
    const isRay2 = ray2Dist > 0.12 && ray2Dist < 1.2 && Math.abs(Math.sin(ray2Angle * 5)) < 0.07;
    const ray2Center = ray2Dist < 0.12;

    const regolithNoise = (Math.random() - 0.5) * 0.05;
    const fineTexture = Math.sin(lat * 45 + lon * 38) * 0.025 + Math.sin(lat * 67 - lon * 52) * 0.015;

    if (ray1Center || ray2Center) {
        c.setRGB(0.84, 0.82, 0.78);
    } else if (isRay1 || isRay2) {
        c.setRGB(0.80, 0.78, 0.74);
    } else if (isMare) {
        const v = mareStrength * 0.1;
        c.setRGB(0.38 + v + regolithNoise, 0.36 + v + regolithNoise, 0.35 + v + regolithNoise);
    } else {
        const base = 0.68 + Math.sin(lat * 5.5 + lon * 3.2) * 0.05;
        c.setRGB(base + regolithNoise + fineTexture, base - 0.01 + regolithNoise + fineTexture, base - 0.02 + regolithNoise + fineTexture);
    }

    if (largeCrater) {
        c.r *= 0.68; c.g *= 0.68; c.b *= 0.68;
    } else if (medCrater) {
        c.r *= 0.82; c.g *= 0.82; c.b *= 0.82;
    } else if (smallCrater) {
        const d = 0.9 + Math.random() * 0.06;
        c.r *= d; c.g *= d; c.b *= d;
    }

    c.r = Math.max(0, Math.min(0.88, c.r));
    c.g = Math.max(0, Math.min(0.88, c.g));
    c.b = Math.max(0, Math.min(0.88, c.b));
}

function applyRealisticPlanetColor(c, bName, ph, th) {
    const lat = ph;
    const lon = th;

    if (bName === 'Sun') {
        const granule = Math.sin(lat * 20 + lon * 25) * 0.09 + Math.sin(lat * 8 - lon * 10) * 0.07;
        const flare = Math.sin(lat * 5 + lon * 7) * 0.06;
        // HDR golden-orange so ONLY the Sun blooms gently without turning white
        c.setRGB(
            Math.max(0.75, Math.min(1.22, 1.08 + granule + flare)),
            Math.max(0.38, Math.min(0.95, 0.70 + granule * 0.85 + flare * 0.7)),
            Math.max(0.06, Math.min(0.42, 0.16 + granule * 0.5))
        );
        return;
    }

    if (bName === 'Moon') {
        applyRealisticMoonColor(c, lat, lon);
        return;
    }

    if (bName === 'Earth') {
        const cloudNoise = Math.sin(lat * 6 + Math.sin(lon * 4)) + Math.sin(lon * 3);
        const isCloud = cloudNoise > 0.72;
        const isPole = Math.abs(Math.cos(lat)) > 0.86 + Math.sin(lon * 4) * 0.04;
        const isLand = Math.sin(lat * 5 + Math.sin(lon * 4) * 2) > 0.12;

        if (isPole) {
            c.setRGB(0.82, 0.86, 0.90);
        } else if (isCloud) {
            const d = Math.random() * 0.05;
            c.setRGB(0.78 + d, 0.81 + d, 0.84 + d);
        } else if (isLand) {
            const desert = Math.abs(lat - Math.PI / 2) < 0.32 && Math.sin(lon * 3) > 0;
            if (desert) c.setRGB(0.70, 0.57, 0.32);
            else c.setRGB(0.14 + Math.random() * 0.04, 0.44 + Math.random() * 0.09, 0.17);
        } else {
            const depth = Math.sin(lat * 8 + lon * 5) * 0.03;
            c.setRGB(0.05, 0.24 + depth, 0.58 + depth);
        }
        return;
    }

    if (bName === 'Jupiter') {
        const bands = Math.sin(lat * 14) + Math.sin(lat * 28) * 0.45 + Math.sin(lat * 44) * 0.2;
        const swirl = Math.sin(lon * 6 + bands * 2.5) * 0.12;
        const bVal = bands * 0.35 + swirl;

        // Great Red Spot
        const spotLat = Math.abs(lat - 1.92);
        const spotLon = Math.abs(lon - Math.PI);
        const spotDist = Math.sqrt(spotLat * spotLat * 2.4 + spotLon * spotLon * 0.9);
        if (spotDist < 0.26) {
            const mix = 1.0 - spotDist / 0.26;
            c.setRGB(0.78, 0.56, 0.40).lerp(new THREE.Color(0.76, 0.27, 0.16), mix);
            return;
        }

        if (bVal > 0.25) c.setRGB(0.84, 0.76, 0.62);       // pale ammonia cream zone
        else if (bVal > -0.1) c.setRGB(0.76, 0.58, 0.38);  // warm ochre band
        else if (bVal > -0.35) c.setRGB(0.62, 0.39, 0.24); // russet belt
        else c.setRGB(0.49, 0.30, 0.19);                   // deep brown belt
        return;
    }

    if (bName === 'Saturn') {
        const bands = Math.sin(lat * 13) * 0.07 + Math.sin(lat * 26) * 0.03;
        const n = (Math.random() - 0.5) * 0.025;
        c.setRGB(
            Math.max(0.50, Math.min(0.86, 0.79 + bands + n)),
            Math.max(0.42, Math.min(0.79, 0.69 + bands * 0.9 + n)),
            Math.max(0.28, Math.min(0.60, 0.48 + bands * 0.7 + n))
        );
        return;
    }

    if (bName === 'Mars') {
        const isPole = Math.abs(Math.cos(lat)) > 0.92 + Math.sin(lon * 3) * 0.02;
        if (isPole) {
            c.setRGB(0.86, 0.85, 0.87);
            return;
        }
        const darkPatch = Math.sin(lat * 4 + Math.sin(lon * 3)) > 0.28;
        const v = (Math.random() - 0.5) * 0.05;
        if (darkPatch) {
            c.setRGB(0.45 + v, 0.19 + v * 0.5, 0.12 + v * 0.3);
        } else {
            c.setRGB(0.76 + v, 0.32 + v * 0.6, 0.17 + v * 0.4);
        }
        return;
    }

    if (bName === 'Venus') {
        const streaks = Math.sin(lat * 10 + lon * 2.5) * 0.06 + Math.sin(lat * 5) * 0.04;
        const n = (Math.random() - 0.5) * 0.02;
        c.setRGB(
            Math.max(0.58, Math.min(0.87, 0.82 + streaks + n)),
            Math.max(0.46, Math.min(0.76, 0.68 + streaks * 0.85 + n)),
            Math.max(0.26, Math.min(0.56, 0.43 + streaks * 0.6 + n))
        );
        return;
    }

    if (bName === 'Uranus') {
        const bands = Math.sin(lat * 7) * 0.035 + Math.cos(lat * 2) * 0.03;
        const n = (Math.random() - 0.5) * 0.02;
        c.setRGB(
            Math.max(0.25, Math.min(0.56, 0.38 + bands + n)),
            Math.max(0.58, Math.min(0.85, 0.76 + bands + n)),
            Math.max(0.64, Math.min(0.89, 0.82 + bands + n))
        );
        return;
    }

    if (bName === 'Neptune') {
        const bands = Math.sin(lat * 9) * 0.04;
        const streak = Math.sin(lon * 4 + lat * 12) > 0.92 ? 0.18 : 0;
        const darkSpot = Math.hypot((lat - 1.85) * 1.8, lon - 2.4) < 0.25;
        if (darkSpot) {
            c.setRGB(0.10, 0.22, 0.56);
        } else {
            c.setRGB(
                Math.max(0.12, Math.min(0.62, 0.18 + bands * 0.3 + streak)),
                Math.max(0.24, Math.min(0.72, 0.38 + bands * 0.6 + streak)),
                Math.max(0.58, Math.min(0.90, 0.82 + bands * 0.5 + streak * 0.3))
            );
        }
        return;
    }

    // Mercury — neutral cratered warm-grey silicate
    const crater = Math.sin(lat * 18 + lon * 14) + Math.cos(lat * 11 - lon * 21);
    const tone = crater > 1.35 ? -0.13 : (Math.random() - 0.5) * 0.06;
    c.setRGB(
        Math.max(0.28, Math.min(0.74, 0.56 + tone)),
        Math.max(0.26, Math.min(0.71, 0.53 + tone)),
        Math.max(0.24, Math.min(0.68, 0.49 + tone))
    );
}

function populateBackgroundStars(startGlowIdx, starBaseR, depthRange, debrisCount) {
    let idx = startGlowIdx;
    const remaining = Math.min(GLOW_CAPACITY - idx, PARTICLE_COUNT - activeBodyCount - idx);
    const targetEnd = idx + Math.max(0, remaining);
    const total = targetEnd - idx;
    const megaCount = Math.max(40, Math.floor(total * 0.004));
    const brightCount = Math.max(250, Math.floor(total * 0.032));
    const mediumCount = Math.max(800, Math.floor(total * 0.095));
    let sIdx = 0;

    while (idx < targetEnd) {
        const i3 = idx * 3;
        const isMega = sIdx < megaCount;
        const isBright = !isMega && sIdx < megaCount + brightCount;
        const isMedium = !isMega && !isBright && sIdx < megaCount + brightCount + mediumCount;
        const isDebris = !isMega && !isBright && !isMedium && sIdx < megaCount + brightCount + mediumCount + debrisCount;

        if (isDebris) {
            const dist = starBaseR * 0.8 + Math.random() * depthRange * 0.7;
            const st = Math.random() * Math.PI * 2;
            const sp = Math.acos(2 * Math.random() - 1);
            const lx = dist * Math.sin(sp) * Math.cos(st);
            const ly = dist * Math.cos(sp);
            const lz = dist * Math.sin(sp) * Math.sin(st);
            glowLocalOffsets[i3] = lx; glowLocalOffsets[i3 + 1] = ly; glowLocalOffsets[i3 + 2] = lz;
            glowPositions[i3] = lx; glowPositions[i3 + 1] = ly; glowPositions[i3 + 2] = lz;
            glowBaseAngles[idx] = Math.atan2(lz, lx);
            glowBaseRadii[idx] = Math.hypot(lx, lz);
            glowIds[idx] = -1;
            glowKinds[idx] = 0;
            glowPhases[idx] = idx * 11.3;

            const rt = Math.random();
            let cr, cg, cb;
            if (rt < 0.25) { cr = 0.9; cg = 0.55; cb = 0.2; }
            else if (rt < 0.5) { cr = 0.9; cg = 0.78; cb = 0.36; }
            else if (rt < 0.75) { cr = 0.62; cg = 0.78; cb = 0.95; }
            else { const g = 0.68 + Math.random() * 0.2; cr = g; cg = g; cb = g; }
            const brightness = 0.55 + Math.random() * 0.45;
            glowColors[i3] = cr * brightness; glowColors[i3 + 1] = cg * brightness; glowColors[i3 + 2] = cb * brightness;
            glowSizes[idx] = Math.random() > 0.78 ? 2.6 : 1.4;
        } else {
            const sr = starBaseR + Math.random() * depthRange;
            const st = Math.random() * Math.PI * 2;
            const sp = Math.acos(2 * Math.random() - 1);
            const lx = sr * Math.sin(sp) * Math.cos(st);
            const ly = sr * Math.cos(sp);
            const lz = sr * Math.sin(sp) * Math.sin(st);
            glowLocalOffsets[i3] = lx; glowLocalOffsets[i3 + 1] = ly; glowLocalOffsets[i3 + 2] = lz;
            glowPositions[i3] = lx; glowPositions[i3 + 1] = ly; glowPositions[i3 + 2] = lz;
            glowBaseAngles[idx] = Math.atan2(lz, lx);
            glowBaseRadii[idx] = Math.hypot(lx, lz);
            glowPhases[idx] = Math.random() * Math.PI * 20;

            if (isMega) {
                glowIds[idx] = -4;
                glowKinds[idx] = 1;
                const t = Math.random();
                let cr, cg, cb;
                if (t < 0.4) { cr = 1.0; cg = 1.0; cb = 1.0; }
                else if (t < 0.65) { cr = 0.75; cg = 0.87; cb = 1.0; }
                else if (t < 0.85) { cr = 1.0; cg = 0.90; cb = 0.66; }
                else { cr = 1.0; cg = 0.62; cb = 0.34; }
                glowColors[i3] = cr * 1.45; glowColors[i3 + 1] = cg * 1.45; glowColors[i3 + 2] = cb * 1.45;
                glowSizes[idx] = 7.2 + Math.random() * 3.0;
            } else if (isBright) {
                glowIds[idx] = -4;
                glowKinds[idx] = 1;
                const t = Math.random();
                let cr, cg, cb;
                if (t < 0.25) { cr = 1.0; cg = 1.0; cb = 1.0; }
                else if (t < 0.45) { cr = 0.70; cg = 0.82; cb = 1.0; }
                else if (t < 0.60) { cr = 1.0; cg = 0.94; cb = 0.78; }
                else if (t < 0.75) { cr = 1.0; cg = 0.82; cb = 0.48; }
                else if (t < 0.88) { cr = 1.0; cg = 0.65; cb = 0.36; }
                else if (t < 0.96) { cr = 1.0; cg = 0.44; cb = 0.32; }
                else { cr = 0.54; cg = 0.66; cb = 1.0; }
                glowColors[i3] = cr * 1.1; glowColors[i3 + 1] = cg * 1.1; glowColors[i3 + 2] = cb * 1.1;
                glowSizes[idx] = 4.2 + Math.random() * 2.0;
            } else if (isMedium) {
                glowIds[idx] = -4;
                glowKinds[idx] = 1;
                const t = Math.random();
                let cr, cg, cb;
                if (t < 0.5) { cr = 1.0; cg = 1.0; cb = 1.0; }
                else if (t < 0.72) { cr = 0.80; cg = 0.90; cb = 1.0; }
                else if (t < 0.88) { cr = 1.0; cg = 0.92; cb = 0.70; }
                else { cr = 1.0; cg = 0.64; cb = 0.42; }
                glowColors[i3] = cr * 0.82; glowColors[i3 + 1] = cg * 0.82; glowColors[i3 + 2] = cb * 0.82;
                glowSizes[idx] = 2.6 + Math.random() * 1.2;
            } else {
                glowIds[idx] = -1;
                glowKinds[idx] = 0;
                const brightness = 0.38 + Math.random() * 0.45;
                const tint = Math.random();
                if (tint < 0.6) {
                    glowColors[i3] = brightness; glowColors[i3 + 1] = brightness; glowColors[i3 + 2] = brightness;
                } else if (tint < 0.82) {
                    glowColors[i3] = brightness * 0.8; glowColors[i3 + 1] = brightness * 0.88; glowColors[i3 + 2] = brightness;
                } else {
                    glowColors[i3] = brightness; glowColors[i3 + 1] = brightness * 0.9; glowColors[i3 + 2] = brightness * 0.78;
                }
                glowSizes[idx] = 1.3 + Math.random() * 0.9;
            }
        }
        idx++;
        sIdx++;
    }
    return idx;
}

function uploadAllAttributes() {
    bodyGeometry.setDrawRange(0, activeBodyCount);
    bodyGeometry.attributes.position.needsUpdate = true;
    bodyGeometry.attributes.color.needsUpdate = true;
    bodyGeometry.attributes.aNormal.needsUpdate = true;
    bodyGeometry.attributes.size.needsUpdate = true;

    glowGeometry.setDrawRange(0, activeGlowCount);
    glowGeometry.attributes.position.needsUpdate = true;
    glowGeometry.attributes.color.needsUpdate = true;
    glowGeometry.attributes.size.needsUpdate = true;
    glowGeometry.attributes.aKind.needsUpdate = true;
    glowGeometry.attributes.aPhase.needsUpdate = true;
}

// --- 5. GENERATE SOLAR SYSTEM VIEW ---
function generateSolarSystem() {
    let bIdx = 0;
    const tempColor = new THREE.Color();

    for (let b = 0; b < BODIES.length; b++) {
        const body = BODIES[b];
        const budget = BODY_BUDGETS[b];
        const angle = orbitAngles[b];
        const ox = Math.cos(angle) * body.orbitR;
        const oz = Math.sin(angle) * body.orbitR;
        const oy = Math.sin(angle) * body.orbitR * Math.sin(body.inc || 0);
        const sphereN = body.hasRings ? Math.floor(budget * 0.6) : budget;
        const pSize = sphereParticleSize(body.r, sphereN, 1.52);

        for (let p = 0; p < sphereN; p++) {
            const i3 = bIdx * 3;
            const pt = fibonacciSpherePoint(p, sphereN, body.r);
            bodyLocalOffsets[i3] = pt.lx;
            bodyLocalOffsets[i3 + 1] = pt.ly;
            bodyLocalOffsets[i3 + 2] = pt.lz;
            // Sun uses zero normal so it glows uniformly without limb darkening
            if (b === 0) {
                bodyLocalNormals[i3] = 0; bodyLocalNormals[i3 + 1] = 0; bodyLocalNormals[i3 + 2] = 0;
                bodyNormals[i3] = 0; bodyNormals[i3 + 1] = 0; bodyNormals[i3 + 2] = 0;
            } else {
                bodyLocalNormals[i3] = pt.nx; bodyLocalNormals[i3 + 1] = pt.ny; bodyLocalNormals[i3 + 2] = pt.nz;
                bodyNormals[i3] = pt.nx; bodyNormals[i3 + 1] = pt.ny; bodyNormals[i3 + 2] = pt.nz;
            }
            bodyPositions[i3] = ox + pt.lx;
            bodyPositions[i3 + 1] = oy + pt.ly;
            bodyPositions[i3 + 2] = oz + pt.lz;
            bodyIds[bIdx] = b;

            tempColor.setHex(body.clrs[Math.floor(Math.random() * body.clrs.length)]);
            applyRealisticPlanetColor(tempColor, body.name, pt.ph, pt.th);
            bodyColors[i3] = tempColor.r;
            bodyColors[i3 + 1] = tempColor.g;
            bodyColors[i3 + 2] = tempColor.b;
            bodySizes[bIdx] = pSize;
            bIdx++;
        }

        if (body.hasRings) {
            const ringN = budget - sphereN;
            const rMin = body.r * 1.3;
            const rMax = body.r * 2.55;
            const rMinSq = rMin * rMin;
            const rMaxSq = rMax * rMax;
            const ringArea = Math.PI * (rMaxSq - rMinSq);
            const ringSize = Math.sqrt(ringArea / ringN) * 1.32;

            for (let p = 0; p < ringN; p++) {
                const i3 = bIdx * 3;
                const ra = Math.random() * Math.PI * 2;
                let rr = Math.sqrt(rMinSq + Math.random() * (rMaxSq - rMinSq));
                // Cassini Division & Encke Gap
                if (rr > body.r * 1.85 && rr < body.r * 2.00 && Math.random() > 0.04) rr += 0.16 * body.r;
                else if (rr > body.r * 2.30 && rr < body.r * 2.38 && Math.random() > 0.08) rr -= 0.08 * body.r;

                const flatX = Math.cos(ra) * rr;
                const flatY = (Math.random() - 0.5) * 0.28;
                const flatZ = Math.sin(ra) * rr;
                bodyLocalOffsets[i3] = flatX; bodyLocalOffsets[i3 + 1] = flatY; bodyLocalOffsets[i3 + 2] = flatZ;
                bodyLocalNormals[i3] = 0; bodyLocalNormals[i3 + 1] = 0; bodyLocalNormals[i3 + 2] = 0;
                bodyNormals[i3] = 0; bodyNormals[i3 + 1] = 0; bodyNormals[i3 + 2] = 0;
                bodyBaseAngles[bIdx] = ra;
                bodyBaseRadii[bIdx] = rr;

                bodyPositions[i3] = ox + flatX;
                bodyPositions[i3 + 1] = oy + (flatY * SATURN_TILT_COS - flatZ * SATURN_TILT_SIN);
                bodyPositions[i3 + 2] = oz + (flatY * SATURN_TILT_SIN + flatZ * SATURN_TILT_COS);
                bodyIds[bIdx] = -5;

                const ratio = (rr - rMin) / (rMax - rMin);
                const bandTone = ratio < 0.25 ? 0.78 : (ratio < 0.58 ? 0.98 : 0.86);
                tempColor.setHex(body.ringClrs[Math.floor(Math.random() * body.ringClrs.length)]);
                bodyColors[i3] = Math.min(0.86, tempColor.r * bandTone);
                bodyColors[i3 + 1] = Math.min(0.82, tempColor.g * bandTone);
                bodyColors[i3 + 2] = Math.min(0.70, tempColor.b * bandTone);
                bodySizes[bIdx] = ringSize;
                bIdx++;
            }
        }
    }

    // All 33 solar system moons — crisp Fibonacci spheres, locked size & shape
    for (const moon of SOLAR_SYSTEM_MOONS) {
        const parentBody = BODIES[moon.parentIdx];
        const parentAngle = orbitAngles[moon.parentIdx];
        const parentX = Math.cos(parentAngle) * parentBody.orbitR;
        const parentY = Math.sin(parentAngle) * parentBody.orbitR * Math.sin(parentBody.inc || 0);
        const parentZ = Math.sin(parentAngle) * parentBody.orbitR;
        const mAngle = moonOrbitAnglesMap[moon.bodyId];
        const moonCX = Math.cos(mAngle) * moon.orbitR;
        const moonCZ = Math.sin(mAngle) * moon.orbitR;
        const mSize = sphereParticleSize(moon.r, moon.budget, 1.5);

        for (let p = 0; p < moon.budget && bIdx < BODY_CAPACITY; p++) {
            const i3 = bIdx * 3;
            const pt = fibonacciSpherePoint(p, moon.budget, moon.r);
            bodyLocalOffsets[i3] = pt.lx; bodyLocalOffsets[i3 + 1] = pt.ly; bodyLocalOffsets[i3 + 2] = pt.lz;
            bodyLocalNormals[i3] = pt.nx; bodyLocalNormals[i3 + 1] = pt.ny; bodyLocalNormals[i3 + 2] = pt.nz;
            bodyNormals[i3] = pt.nx; bodyNormals[i3 + 1] = pt.ny; bodyNormals[i3 + 2] = pt.nz;
            bodyPositions[i3] = parentX + moonCX + pt.lx;
            bodyPositions[i3 + 1] = parentY + pt.ly;
            bodyPositions[i3 + 2] = parentZ + moonCZ + pt.lz;
            bodyIds[bIdx] = moon.bodyId;

            tempColor.setHex(moon.colors[Math.floor(Math.random() * moon.colors.length)]);
            const craterNoise = Math.random() > 0.87 ? -0.14 : (Math.random() - 0.5) * 0.06;
            bodyColors[i3] = Math.max(0.05, Math.min(0.86, tempColor.r + craterNoise));
            bodyColors[i3 + 1] = Math.max(0.05, Math.min(0.86, tempColor.g + craterNoise));
            bodyColors[i3 + 2] = Math.max(0.05, Math.min(0.86, tempColor.b + craterNoise));
            bodySizes[bIdx] = mSize;
            bIdx++;
        }
    }
    activeBodyCount = bIdx;

    // Glow Layer: Asteroid Belt, Kuiper Belt, Deep-space asteroids, Wandering Stars, Starfield
    let gIdx = 0;

    for (let p = 0; p < ASTEROID_BUDGET && gIdx < GLOW_CAPACITY; p++) {
        const i3 = gIdx * 3;
        const a = Math.random() * Math.PI * 2;
        const r = 140 + Math.random() * 30;
        const clump = Math.sin(a * 5) * 3 + Math.sin(a * 11) * 1.5;
        const spread = Math.random() > 0.85 ? 4.0 : 1.5;
        const lx = Math.cos(a) * (r + clump) + (Math.random() - 0.5) * spread;
        const ly = (Math.random() - 0.5) * 5.0;
        const lz = Math.sin(a) * (r + clump) + (Math.random() - 0.5) * spread;
        glowLocalOffsets[i3] = lx; glowLocalOffsets[i3 + 1] = ly; glowLocalOffsets[i3 + 2] = lz;
        glowPositions[i3] = lx; glowPositions[i3 + 1] = ly; glowPositions[i3 + 2] = lz;
        glowBaseAngles[gIdx] = Math.atan2(lz, lx);
        glowBaseRadii[gIdx] = Math.hypot(lx, lz);
        glowIds[gIdx] = -2;
        glowKinds[gIdx] = 0;
        glowPhases[gIdx] = Math.random() * Math.PI * 20;

        const type = Math.random();
        let cr, cg, cb;
        if (type < 0.3) { cr = 0.72; cg = 0.44; cb = 0.22; }
        else if (type < 0.6) { cr = 0.78; cg = 0.64; cb = 0.34; }
        else if (type < 0.8) { cr = 0.56; cg = 0.42; cb = 0.28; }
        else { const g = 0.52 + Math.random() * 0.2; cr = g; cg = g * 0.96; cb = g * 0.9; }
        glowColors[i3] = cr * 0.82; glowColors[i3 + 1] = cg * 0.82; glowColors[i3 + 2] = cb * 0.82;
        glowSizes[gIdx] = Math.random() > 0.9 ? 2.1 : 1.1;
        gIdx++;
    }

    for (let p = 0; p < KUIPER_BUDGET && gIdx < GLOW_CAPACITY; p++) {
        const i3 = gIdx * 3;
        const a = Math.random() * Math.PI * 2;
        const r = 420 + Math.random() * 100;
        const clump = Math.sin(a * 3) * 4;
        const spread = Math.random() > 0.75 ? 8.0 : 3.5;
        const lx = Math.cos(a) * (r + clump) + (Math.random() - 0.5) * spread;
        const ly = (Math.random() - 0.5) * 10.0;
        const lz = Math.sin(a) * (r + clump) + (Math.random() - 0.5) * spread;
        glowLocalOffsets[i3] = lx; glowLocalOffsets[i3 + 1] = ly; glowLocalOffsets[i3 + 2] = lz;
        glowPositions[i3] = lx; glowPositions[i3 + 1] = ly; glowPositions[i3 + 2] = lz;
        glowBaseAngles[gIdx] = Math.atan2(lz, lx);
        glowBaseRadii[gIdx] = Math.hypot(lx, lz);
        glowIds[gIdx] = -3;
        glowKinds[gIdx] = 0;
        glowPhases[gIdx] = Math.random() * Math.PI * 20;

        const kt = Math.random();
        let cr, cg, cb;
        if (kt < 0.4) { cr = 0.52; cg = 0.66; cb = 0.85; }
        else if (kt < 0.7) { cr = 0.62; cg = 0.68; cb = 0.76; }
        else if (kt < 0.88) { cr = 0.48; cg = 0.76; cb = 0.86; }
        else { cr = 0.78; cg = 0.82; cb = 0.88; }
        glowColors[i3] = cr * 0.78; glowColors[i3 + 1] = cg * 0.78; glowColors[i3 + 2] = cb * 0.78;
        glowSizes[gIdx] = Math.random() > 0.84 ? 2.4 : 1.3;
        gIdx++;
    }

    for (let p = 0; p < SCATTERED_BUDGET && gIdx < GLOW_CAPACITY; p++) {
        const i3 = gIdx * 3;
        const dist = 520 + Math.random() * 330;
        const a = Math.random() * Math.PI * 2;
        const elev = (Math.random() - 0.5) * Math.PI;
        const lx = dist * Math.cos(elev) * Math.cos(a);
        const ly = dist * Math.sin(elev);
        const lz = dist * Math.cos(elev) * Math.sin(a);
        glowLocalOffsets[i3] = lx; glowLocalOffsets[i3 + 1] = ly; glowLocalOffsets[i3 + 2] = lz;
        glowPositions[i3] = lx; glowPositions[i3 + 1] = ly; glowPositions[i3 + 2] = lz;
        glowBaseAngles[gIdx] = Math.atan2(lz, lx);
        glowBaseRadii[gIdx] = Math.hypot(lx, lz);
        glowIds[gIdx] = -2;
        glowKinds[gIdx] = 0;
        glowPhases[gIdx] = Math.random() * Math.PI * 20;

        const rt = Math.random();
        let cr, cg, cb;
        if (rt < 0.25) { cr = 0.85; cg = 0.52; cb = 0.2; }
        else if (rt < 0.5) { cr = 0.85; cg = 0.74; cb = 0.34; }
        else if (rt < 0.75) { cr = 0.58; cg = 0.76; cb = 0.92; }
        else { const g = 0.65 + Math.random() * 0.2; cr = g; cg = g; cb = g; }
        const brightness = 0.42 + Math.random() * 0.36;
        glowColors[i3] = cr * brightness; glowColors[i3 + 1] = cg * brightness; glowColors[i3 + 2] = cb * brightness;
        glowSizes[gIdx] = Math.random() > 0.86 ? 2.2 : 1.2;
        gIdx++;
    }

    for (let w = 0; w < WANDERING_STAR_COUNT && gIdx < GLOW_CAPACITY; w++) {
        const i3 = gIdx * 3;
        const orbitR = 80 + Math.random() * 420;
        const angle = Math.random() * Math.PI * 2;
        const inclination = (Math.random() - 0.5) * 0.6;
        const lx = Math.cos(angle) * orbitR;
        const ly = Math.sin(inclination) * orbitR * 0.15;
        const lz = Math.sin(angle) * orbitR;
        glowLocalOffsets[i3] = lx; glowLocalOffsets[i3 + 1] = ly; glowLocalOffsets[i3 + 2] = lz;
        glowPositions[i3] = lx; glowPositions[i3 + 1] = ly; glowPositions[i3 + 2] = lz;
        glowBaseAngles[gIdx] = angle;
        glowBaseRadii[gIdx] = orbitR;
        glowIds[gIdx] = -42;
        glowKinds[gIdx] = 2;
        glowPhases[gIdx] = Math.random() * Math.PI * 20;

        const t = Math.random();
        let cr, cg, cb;
        if (t < 0.3) { cr = 1.0; cg = 1.0; cb = 1.0; }
        else if (t < 0.5) { cr = 0.7; cg = 0.85; cb = 1.0; }
        else if (t < 0.68) { cr = 1.0; cg = 0.88; cb = 0.5; }
        else if (t < 0.84) { cr = 1.0; cg = 0.55; cb = 0.24; }
        else { cr = 0.86; cg = 0.44; cb = 1.0; }
        glowColors[i3] = cr * 1.15; glowColors[i3 + 1] = cg * 1.15; glowColors[i3 + 2] = cb * 1.15;
        glowSizes[gIdx] = 4.0 + Math.random() * 2.2;
        gIdx++;
    }

    activeGlowCount = populateBackgroundStars(gIdx, 530, 720, 0);

    orbitLinesGroup.visible = true;
    moonOrbitLinesGroup.visible = false;
    isSolarSystemView = true;
    uploadAllAttributes();
    setTitleTheme('Solar System', '#ffaa44', 'Drag to rotate · Scroll to zoom · Double-click a planet');
}

// --- 6. GENERATE INDIVIDUAL PLANET VIEW ---
function generatePlanetView(view) {
    isSolarSystemView = false;
    currentPlanetViewMoons = [];
    planetViewMoonAngles = [];

    const moons = view.moons || [];
    const totalMoonParticles = moons.reduce((sum, m) => sum + m.particles, 0);
    const starParticles = Math.floor(PARTICLE_COUNT * 0.15);
    const availableForBodies = Math.min(BODY_CAPACITY, PARTICLE_COUNT - starParticles);
    const planetParticles = availableForBodies - totalMoonParticles;
    const planetEnd = view.hasRings ? Math.floor(planetParticles * 0.55) : planetParticles;
    const isSun = view.name === 'Sun';
    const tempColor = new THREE.Color();

    let bIdx = 0;

    // Planet sphere — exact Fibonacci sphere, constant world-space particle size
    const planetSize = sphereParticleSize(view.radius, planetEnd, 1.5);
    for (let i = 0; i < planetEnd && bIdx < BODY_CAPACITY; i++) {
        const i3 = bIdx * 3;
        const pt = fibonacciSpherePoint(i, planetEnd, view.radius);
        bodyLocalOffsets[i3] = pt.lx; bodyLocalOffsets[i3 + 1] = pt.ly; bodyLocalOffsets[i3 + 2] = pt.lz;
        bodyPositions[i3] = pt.lx; bodyPositions[i3 + 1] = pt.ly; bodyPositions[i3 + 2] = pt.lz;
        if (isSun) {
            bodyLocalNormals[i3] = 0; bodyLocalNormals[i3 + 1] = 0; bodyLocalNormals[i3 + 2] = 0;
            bodyNormals[i3] = 0; bodyNormals[i3 + 1] = 0; bodyNormals[i3 + 2] = 0;
        } else {
            bodyLocalNormals[i3] = pt.nx; bodyLocalNormals[i3 + 1] = pt.ny; bodyLocalNormals[i3 + 2] = pt.nz;
            bodyNormals[i3] = pt.nx; bodyNormals[i3 + 1] = pt.ny; bodyNormals[i3 + 2] = pt.nz;
        }
        bodyIds[bIdx] = -1;

        tempColor.setHex(view.main);
        if (view.second) tempColor.lerp(new THREE.Color(view.second), Math.sin(pt.ly * 0.2) * 0.5 + 0.5);
        if (view.third) tempColor.lerp(new THREE.Color(view.third), Math.random() * 0.25);
        applyRealisticPlanetColor(tempColor, view.name, pt.ph, pt.th);

        bodyColors[i3] = tempColor.r;
        bodyColors[i3 + 1] = tempColor.g;
        bodyColors[i3 + 2] = tempColor.b;
        bodySizes[bIdx] = planetSize;
        bIdx++;
    }

    // Saturn rings — uniform area, crisp Cassini & Encke gaps, exact 26.7° tilt
    if (view.hasRings) {
        const ringCount = planetParticles - planetEnd;
        const rMin = view.radius * 1.25;
        const rMax = view.radius * 2.85;
        const rMinSq = rMin * rMin;
        const rMaxSq = rMax * rMax;
        const ringArea = Math.PI * (rMaxSq - rMinSq);
        const ringSize = Math.sqrt(ringArea / Math.max(1, ringCount)) * 1.32;

        for (let i = 0; i < ringCount && bIdx < BODY_CAPACITY; i++) {
            const i3 = bIdx * 3;
            const angle = Math.random() * Math.PI * 2;
            let r = Math.sqrt(rMinSq + Math.random() * (rMaxSq - rMinSq));
            if (r > view.radius * 1.82 && r < view.radius * 1.98 && Math.random() > 0.03) r += 0.16 * view.radius;
            else if (r > view.radius * 2.28 && r < view.radius * 2.36 && Math.random() > 0.06) r -= 0.08 * view.radius;

            const flatX = Math.cos(angle) * r;
            const flatY = (Math.random() - 0.5) * 0.9;
            const flatZ = Math.sin(angle) * r;
            const tiltedY = flatY * SATURN_TILT_COS - flatZ * SATURN_TILT_SIN;
            const tiltedZ = flatY * SATURN_TILT_SIN + flatZ * SATURN_TILT_COS;
            bodyLocalOffsets[i3] = flatX; bodyLocalOffsets[i3 + 1] = tiltedY; bodyLocalOffsets[i3 + 2] = tiltedZ;
            bodyPositions[i3] = flatX; bodyPositions[i3 + 1] = tiltedY; bodyPositions[i3 + 2] = tiltedZ;
            bodyLocalNormals[i3] = 0; bodyLocalNormals[i3 + 1] = 0; bodyLocalNormals[i3 + 2] = 0;
            bodyNormals[i3] = 0; bodyNormals[i3 + 1] = 0; bodyNormals[i3 + 2] = 0;
            bodyIds[bIdx] = -1;

            const ringDist = r / view.radius;
            const bandBright = ringDist < 1.55 ? 0.78 : (ringDist < 2.0 ? 0.98 : 0.85);
            const variation = (Math.random() - 0.5) * 0.08;
            tempColor.setHex(view.ringClr || 0xdcc89f);
            bodyColors[i3] = Math.max(0.25, Math.min(0.86, (tempColor.r + variation) * bandBright));
            bodyColors[i3 + 1] = Math.max(0.22, Math.min(0.80, (tempColor.g + variation * 0.8) * bandBright));
            bodyColors[i3 + 2] = Math.max(0.18, Math.min(0.66, (tempColor.b + variation * 0.5) * bandBright));
            bodySizes[bIdx] = ringSize;
            bIdx++;
        }
    }

    // Orbiting moons — crisp Fibonacci spheres, constant size & shape
    for (let m = 0; m < moons.length; m++) {
        const moon = moons[m];
        const moonAngle = (Math.PI * 2 * m / moons.length) + Math.random() * 0.5;
        planetViewMoonAngles.push(moonAngle);
        const moonStartIdx = bIdx;
        const moonCX = Math.cos(moonAngle) * moon.orbitR;
        const moonCZ = Math.sin(moonAngle) * moon.orbitR;
        const mSize = sphereParticleSize(moon.r, moon.particles, 1.5);
        const isEarthMoon = moon.name === 'Moon' && view.name === 'Earth';

        for (let p = 0; p < moon.particles && bIdx < BODY_CAPACITY; p++) {
            const i3 = bIdx * 3;
            const pt = fibonacciSpherePoint(p, moon.particles, moon.r);
            bodyLocalOffsets[i3] = pt.lx; bodyLocalOffsets[i3 + 1] = pt.ly; bodyLocalOffsets[i3 + 2] = pt.lz;
            bodyLocalNormals[i3] = pt.nx; bodyLocalNormals[i3 + 1] = pt.ny; bodyLocalNormals[i3 + 2] = pt.nz;
            bodyNormals[i3] = pt.nx; bodyNormals[i3 + 1] = pt.ny; bodyNormals[i3 + 2] = pt.nz;
            bodyPositions[i3] = moonCX + pt.lx; bodyPositions[i3 + 1] = pt.ly; bodyPositions[i3 + 2] = moonCZ + pt.lz;
            bodyIds[bIdx] = -50 - m;

            tempColor.setHex(moon.main);
            if (moon.second) tempColor.lerp(new THREE.Color(moon.second), Math.random() * 0.5);
            if (moon.third) tempColor.lerp(new THREE.Color(moon.third), Math.random() * 0.3);

            if (isEarthMoon) {
                applyRealisticMoonColor(tempColor, pt.ph, pt.th);
            } else {
                const detail = (Math.random() > 0.85 ? -0.14 : (Math.random() - 0.5) * 0.06);
                tempColor.r = Math.max(0.05, Math.min(0.86, tempColor.r + detail));
                tempColor.g = Math.max(0.05, Math.min(0.86, tempColor.g + detail));
                tempColor.b = Math.max(0.05, Math.min(0.86, tempColor.b + detail));
            }
            bodyColors[i3] = tempColor.r;
            bodyColors[i3 + 1] = tempColor.g;
            bodyColors[i3 + 2] = tempColor.b;
            bodySizes[bIdx] = mSize;
            bIdx++;
        }

        currentPlanetViewMoons.push({
            startIdx: moonStartIdx,
            endIdx: bIdx,
            orbitR: moon.orbitR,
            speed: moon.speed
        });
    }
    activeBodyCount = bIdx;

    rebuildMoonOrbitLines(moons);
    orbitLinesGroup.visible = false;
    moonOrbitLinesGroup.visible = moons.length > 0;
    moonOrbitLinesGroup.scale.setScalar(1.0);

    let viewCamZ = isMobile ? 180 : 150;
    if (moons.length > 0) {
        const farthest = Math.max(...moons.map((m) => m.orbitR + m.r));
        viewCamZ = Math.max(viewCamZ, farthest * (isMobile ? 2.6 : 2.2));
    }
    const starBaseR = Math.max(300, viewCamZ * 1.2);
    activeGlowCount = populateBackgroundStars(0, starBaseR, 420, Math.floor(starParticles * 0.08));

    uploadAllAttributes();
    const moonCount = typeof view.realMoonCount === 'number' ? view.realMoonCount : null;
    const moonHint = moonCount !== null ? ` · ${moonCount} moon${moonCount === 1 ? '' : 's'}` : '';
    setTitleTheme(view.name, view.accent || '#ffaa44', `Detail view${moonHint} · Double-click to return`);
}

// --- 7. INPUT & VIEW STATE ---
let handRotation = { x: 0, y: 0 };
let handVelocity = { x: 0, y: 0 };
let ambientSpinY = 0;
let lastHandPos = null;
let smoothedHandPos = null;
let activeHandLabel = null;
const handEmaAlpha = isMobile ? 0.48 : 0.62; // Higher = faster, snappier tracking
const handDeadZone = isMobile ? 0.003 : 0.002;
const handSensitivity = isMobile ? 14 : 18;
const handMaxDelta = 0.28; // Allow fast hand sweeps without dropping them
const handMaxVelocity = 0.28;
const THUMBS_UP_HOLD_MS = 350;
const THUMBS_UP_MIN_FRAMES = 4;
const THUMBS_UP_RELEASE_GRACE_MS = 120;
const THUMBS_UP_COOLDOWN_MS = 900;
const MIN_HAND_SCORE = 0.70;
const MIN_PALM_SIZE = 0.06;
let thumbsUpDir = 0;
let thumbsUpStartTime = 0;
let thumbsUpFrames = 0;
let thumbsUpLastSeenTime = 0;
let thumbsUpArmed = true;

let expansionFactor = 0;
let smoothedExpansion = 0;
let touchExpansion = 0;
let userZoomOffset = 0;
let lastSwitchTime = 0;

let focusedPlanetIdx = -1;
let focusTransition = 0;
let cameraTargetX = 0;
let cameraTargetY = 0;
let lastPlanetViewIndex = 0;
let focusBeforeSequence = -1;
let focusBeforeClick = -1;
let lastClickTimestamp = 0;
const DBLCLICK_THRESHOLD_MS = 300;

function resetCameraState(resetFocus = true) {
    handRotation.x = 0;
    handRotation.y = 0;
    handVelocity.x = 0;
    handVelocity.y = 0;
    ambientSpinY = 0;
    userZoomOffset = 0;
    touchExpansion = 0;
    expansionFactor = 0;
    smoothedExpansion = 0;
    if (resetFocus) {
        focusedPlanetIdx = -1;
        focusTransition = 0;
    }
}

function switchView(index) {
    currentViewIndex = (index + PLANET_VIEWS.length) % PLANET_VIEWS.length;
    const view = PLANET_VIEWS[currentViewIndex];

    if (view.isSolarSystem) {
        particleSystem.rotation.x = DEFAULT_SOLAR_TILT_X;
        particleSystem.rotation.y = 0;
        camera.position.set(0, 0, DEFAULT_SOLAR_CAM_Z);
        generateSolarSystem();
    } else {
        resetCameraState(true);
        particleSystem.rotation.set(0, 0, 0);
        camera.position.set(0, 0, isMobile ? 180 : 150);
        generatePlanetView(view);
    }
    updateActiveNavPill(currentViewIndex);
}

// --- 8. SOLAR SYSTEM ORBIT UPDATE ---
function updateOrbits(dt) {
    if (!isSolarSystemView) return;
    const dtScale = Math.min(dt * 60, 3);

    for (let b = 0; b < BODIES.length; b++) {
        orbitAngles[b] += BODIES[b].speed * 0.008 * dtScale;
        const a = orbitAngles[b];
        const body = BODIES[b];
        bodyPosX[b] = Math.cos(a) * body.orbitR;
        bodyPosY[b] = Math.sin(a) * body.orbitR * Math.sin(body.inc || 0);
        bodyPosZ[b] = Math.sin(a) * body.orbitR;
        const spin = b === 0 ? (ambientTime * 0.03) : (ambientTime * (0.05 + b * 0.008));
        bodyCosA[b] = Math.cos(spin);
        bodySinA[b] = Math.sin(spin);
    }

    for (const moon of SOLAR_SYSTEM_MOONS) {
        moonOrbitAnglesMap[moon.bodyId] += moon.orbitSpeed * dtScale;
    }
}

// --- 9. HIT TESTING & PROJECTION ---
function projectToScreen(x, y, z) {
    const vec = new THREE.Vector3(x, y, z);
    vec.applyMatrix4(particleSystem.matrixWorld);
    vec.project(camera);
    return {
        x: (vec.x * 0.5 + 0.5) * window.innerWidth,
        y: (-vec.y * 0.5 + 0.5) * window.innerHeight
    };
}

function getPlanetCenter(bodyIdx) {
    if (!isSolarSystemView) return null;
    const a = orbitAngles[bodyIdx];
    const body = BODIES[bodyIdx];
    return {
        x: Math.cos(a) * body.orbitR,
        y: Math.sin(a) * body.orbitR * Math.sin(body.inc || 0),
        z: Math.sin(a) * body.orbitR
    };
}

function findClickedPlanet(screenX, screenY) {
    let bestIdx = -1;
    let bestDist = Infinity;
    const hitRadius = 45;
    const activeExp = Math.max(expansionFactor, touchExpansion);

    for (let b = 0; b < BODIES.length; b++) {
        const center = getPlanetCenter(b);
        if (!center) continue;
        const screen = projectToScreen(center.x, center.y, center.z);
        const dist = Math.hypot(screen.x - screenX, screen.y - screenY);
        const zoomBoost = Math.max(1, 1 + activeExp * 0.4);
        const scaledRadius = (hitRadius + BODIES[b].r * 2.5) * zoomBoost;
        if (dist < scaledRadius && dist < bestDist) {
            bestDist = dist;
            bestIdx = b;
        }
    }
    return bestIdx;
}

// --- 10. MOBILE TOUCH CONTROLS ---
let touchStartX = 0;
let touchStartY = 0;
let touchDownX = 0;
let touchDownY = 0;
let touchMoved = false;
let wasMultiTouch = false;
let initialPinchDistance = 0;
let lastTapTime = 0;
let focusBeforeTap = -1;
const TAP_MOVE_THRESHOLD_PX = 12;

function returnFromDetailView() {
    // Always return to Solar System focused on the planet currently being viewed
    // (for standalone Moon view [5], focus Earth [3]).
    const targetBodyIdx = currentViewIndex === 5 ? 3 : BODY_TO_PLANET_VIEW.indexOf(currentViewIndex);
    resetCameraState(false);
    focusTransition = 0;
    switchView(0);
    focusedPlanetIdx = targetBodyIdx >= 0 ? targetBodyIdx : -1;
}

if (isMobile) {
    renderer.domElement.addEventListener('touchstart', (e) => {
        if (e.touches.length === 1) {
            touchStartX = touchDownX = e.touches[0].clientX;
            touchStartY = touchDownY = e.touches[0].clientY;
            touchMoved = false;
        } else if (e.touches.length === 2) {
            wasMultiTouch = true;
            touchMoved = true;
            initialPinchDistance = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
        }
    }, { passive: true });

    renderer.domElement.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (e.touches.length === 1 && !wasMultiTouch) {
            const x = e.touches[0].clientX;
            const y = e.touches[0].clientY;
            if (Math.hypot(x - touchDownX, y - touchDownY) > TAP_MOVE_THRESHOLD_PX) {
                touchMoved = true;
            }
            const deltaX = x - touchStartX;
            const deltaY = y - touchStartY;
            const tSens = 0.012;
            handRotation.y += deltaX * tSens;
            handRotation.x += deltaY * tSens;
            const vx = handVelocity.x * 0.5 + deltaY * tSens * 0.5;
            const vy = handVelocity.y * 0.5 + deltaX * tSens * 0.5;
            handVelocity.x = Math.sign(vx) * Math.min(Math.abs(vx), handMaxVelocity);
            handVelocity.y = Math.sign(vy) * Math.min(Math.abs(vy), handMaxVelocity);
            touchStartX = x;
            touchStartY = y;
        } else if (e.touches.length === 2) {
            wasMultiTouch = true;
            touchMoved = true;
            const distance = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            const pinchDelta = (distance - initialPinchDistance) * 0.012;
            // Match gestureHandZoom's 0..2.2 range so there is no dead-zone while pinching
            touchExpansion = Math.max(0, Math.min(2.2, touchExpansion + pinchDelta));
            initialPinchDistance = distance;
        }
    }, { passive: false });

    renderer.domElement.addEventListener('touchend', (e) => {
        if (e.touches.length !== 0) return;

        // Ignore tap/double-tap detection after dragging or two-finger pinching
        if (touchMoved || wasMultiTouch) {
            touchMoved = false;
            wasMultiTouch = false;
            return;
        }

        const now = Date.now();
        const tapX = touchDownX;
        const tapY = touchDownY;

        if (now - lastTapTime > 350) {
            focusBeforeSequence = focusedPlanetIdx;
            focusBeforeTap = focusedPlanetIdx;
            if (isSolarSystemView) {
                const clickedIdx = findClickedPlanet(tapX, tapY);
                if (clickedIdx >= 0) {
                    if (focusedPlanetIdx !== clickedIdx) focusTransition = 0;
                    focusedPlanetIdx = clickedIdx;
                } else {
                    focusedPlanetIdx = -1;
                }
            }
            lastTapTime = now;
        } else {
            focusedPlanetIdx = focusBeforeTap;
            focusTransition = 0;

            if (isSolarSystemView) {
                const clickedIdx = findClickedPlanet(tapX, tapY);
                if (clickedIdx >= 0 && clickedIdx < BODY_TO_PLANET_VIEW.length) {
                    focusedPlanetIdx = -1;
                    lastPlanetViewIndex = clickedIdx;
                    switchView(BODY_TO_PLANET_VIEW[clickedIdx]);
                } else {
                    switchView(currentViewIndex + 1);
                }
            } else {
                returnFromDetailView();
            }
            lastTapTime = 0;
        }
    });
}

// --- 11. DESKTOP MOUSE & KEYBOARD CONTROLS ---
let isMouseDragging = false;
if (!isMobile) {
    let lastMouseX = 0;
    let lastMouseY = 0;
    const mouseSensitivity = 0.008;

    renderer.domElement.addEventListener('mousedown', (e) => {
        if (e.button === 0) {
            isMouseDragging = true;
            lastMouseX = e.clientX;
            lastMouseY = e.clientY;
            renderer.domElement.style.cursor = 'grabbing';
        }
    });

    renderer.domElement.addEventListener('mousemove', (e) => {
        if (isMouseDragging) {
            const deltaX = e.clientX - lastMouseX;
            const deltaY = e.clientY - lastMouseY;
            handRotation.y += deltaX * mouseSensitivity;
            handRotation.x += deltaY * mouseSensitivity;
            const vx = handVelocity.x * 0.5 + deltaY * mouseSensitivity * 0.5;
            const vy = handVelocity.y * 0.5 + deltaX * mouseSensitivity * 0.5;
            handVelocity.x = Math.sign(vx) * Math.min(Math.abs(vx), handMaxVelocity);
            handVelocity.y = Math.sign(vy) * Math.min(Math.abs(vy), handMaxVelocity);
            lastMouseX = e.clientX;
            lastMouseY = e.clientY;
        } else if (isSolarSystemView) {
            renderer.domElement.style.cursor = findClickedPlanet(e.clientX, e.clientY) >= 0 ? 'pointer' : 'default';
        }
    });

    const stopMouseDrag = () => {
        isMouseDragging = false;
        renderer.domElement.style.cursor = 'default';
    };
    window.addEventListener('mouseup', stopMouseDrag);
    renderer.domElement.addEventListener('mouseleave', stopMouseDrag);
}

window.addEventListener('wheel', (e) => {
    e.preventDefault();
    userZoomOffset += e.deltaY * 0.25;
    userZoomOffset = Math.max(-390, Math.min(500, userZoomOffset));
}, { passive: false });

renderer.domElement.addEventListener('click', (e) => {
    if (isMobile || !isSolarSystemView) return;
    const now = Date.now();
    if (now - lastClickTimestamp > DBLCLICK_THRESHOLD_MS) {
        focusBeforeSequence = focusedPlanetIdx;
    }
    lastClickTimestamp = now;
    focusBeforeClick = focusedPlanetIdx;
    const clickedIdx = findClickedPlanet(e.clientX, e.clientY);
    if (clickedIdx >= 0) {
        if (focusedPlanetIdx !== clickedIdx) focusTransition = 0;
        focusedPlanetIdx = clickedIdx;
    } else {
        focusedPlanetIdx = -1;
    }
});

renderer.domElement.addEventListener('dblclick', (e) => {
    if (isMobile) return;

    if (isSolarSystemView) {
        focusedPlanetIdx = focusBeforeClick;
        const clickedIdx = findClickedPlanet(e.clientX, e.clientY);
        if (clickedIdx >= 0 && clickedIdx < BODY_TO_PLANET_VIEW.length) {
            focusedPlanetIdx = -1;
            focusTransition = 0;
            lastPlanetViewIndex = clickedIdx;
            switchView(BODY_TO_PLANET_VIEW[clickedIdx]);
        }
    } else {
        returnFromDetailView();
    }
});

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && focusedPlanetIdx >= 0) {
        focusedPlanetIdx = -1;
        showGestureIndicator('Unfocused');
    } else if (e.key === 'ArrowRight') {
        focusedPlanetIdx = -1;
        focusTransition = 0;
        switchView(currentViewIndex + 1);
    } else if (e.key === 'ArrowLeft') {
        focusedPlanetIdx = -1;
        focusTransition = 0;
        switchView(currentViewIndex - 1);
    } else if (e.key.toLowerCase() === 'r') {
        resetCameraState(true);
        showGestureIndicator('View Reset');
    } else if (e.key >= '0' && e.key <= '9') {
        const idx = parseInt(e.key, 10);
        if (idx < PLANET_VIEWS.length) {
            focusedPlanetIdx = -1;
            focusTransition = 0;
            switchView(idx);
        }
    }
});

dismissLoadingBtn.addEventListener('click', () => {
    hideLoadingOverlay();
    setCameraStatus('Mouse / touch controls active');
});

resetBtn.addEventListener('click', () => {
    resetCameraState(true);
    if (isSolarSystemView) {
        particleSystem.rotation.x = DEFAULT_SOLAR_TILT_X;
        particleSystem.rotation.y = 0;
    }
    showGestureIndicator('View Reset');
});

helpToggleBtn.addEventListener('click', () => {
    const isHidden = helpPanelEl.classList.toggle('hidden');
    helpToggleBtn.classList.toggle('active', !isHidden);
});

// --- 12. MEDIAPIPE HAND TRACKING (WITH GRACEFUL FALLBACK) ---
let cameraEnabled = true;
let cameraUtils = null;
let hands = null;
let handTrackingInitialized = false;

function getPalmMetrics(landmarks) {
    const wrist = landmarks[0];
    const indexMcp = landmarks[5];
    const middleMcp = landmarks[9];
    const pinkyMcp = landmarks[17];
    // Use max of vertical palm height and knuckle span so side-profile poses keep stable scale
    const palmSize = Math.max(
        Math.hypot(wrist.x - middleMcp.x, wrist.y - middleMcp.y),
        Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y)
    );
    const center = {
        x: (wrist.x + indexMcp.x + middleMcp.x + pinkyMcp.x) * 0.25,
        y: (wrist.y + indexMcp.y + middleMcp.y + pinkyMcp.y) * 0.25
    };
    return { palmSize, center };
}

const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]
];

function clearWebcamOverlay() {
    if (!overlayCtx || !webcamOverlay) return;
    overlayCtx.clearRect(0, 0, webcamOverlay.width, webcamOverlay.height);
}

function drawWebcamOverlay(landmarksList, handednessList, thumbsIdx) {
    if (!overlayCtx || !webcamOverlay) return;
    const w = webcamOverlay.width;
    const h = webcamOverlay.height;
    overlayCtx.clearRect(0, 0, w, h);

    for (let i = 0; i < landmarksList.length; i++) {
        const lm = landmarksList[i];
        const isThumbs = i === thumbsIdx;
        const label = handednessList[i] && handednessList[i].label;
        // Match object-fit: cover cropping if the webcam returns a non-4:3 stream (e.g. 16:9)
        const vw = videoElement.videoWidth || w;
        const vh = videoElement.videoHeight || h;
        const videoAspect = vw / vh;
        const boxAspect = w / h;
        let drawW = w, drawH = h, offX = 0, offY = 0;
        if (videoAspect > boxAspect) {
            drawW = h * videoAspect;
            offX = (w - drawW) * 0.5;
        } else if (videoAspect < boxAspect) {
            drawH = w / videoAspect;
            offY = (h - drawH) * 0.5;
        }
        // Mirrored coordinates so skeleton matches CSS scaleX(-1) video while text stays readable
        const px = (idx) => offX + (1 - lm[idx].x) * drawW;
        const py = (idx) => offY + lm[idx].y * drawH;

        overlayCtx.strokeStyle = isThumbs ? 'rgba(255, 184, 72, 0.95)' : 'rgba(92, 232, 168, 0.78)';
        overlayCtx.lineWidth = isThumbs ? 2.2 : 1.3;
        overlayCtx.beginPath();
        for (const [a, b] of HAND_CONNECTIONS) {
            overlayCtx.moveTo(px(a), py(a));
            overlayCtx.lineTo(px(b), py(b));
        }
        overlayCtx.stroke();

        for (let p = 0; p < lm.length; p++) {
            const isThumbTip = p === 4;
            overlayCtx.fillStyle = (isThumbs && isThumbTip) ? '#ffd166' : (isThumbs ? '#ffaa44' : '#7ef9c2');
            overlayCtx.beginPath();
            overlayCtx.arc(px(p), py(p), (isThumbs && isThumbTip) ? 3.4 : 1.8, 0, Math.PI * 2);
            overlayCtx.fill();
        }

        if (label) {
            // Show real user hand letter inside the webcam preview corner
            const userHandLetter = label === 'Right' ? 'L' : (label === 'Left' ? 'R' : '?');
            overlayCtx.font = 'bold 11px sans-serif';
            overlayCtx.fillStyle = isThumbs ? '#ffd166' : '#ffffff';
            overlayCtx.fillText(userHandLetter, Math.max(4, Math.min(w - 14, px(0) - 4)), Math.max(12, Math.min(h - 4, py(0) - 6)));
        }
    }
}

function resetHandTrackingState() {
    lastHandPos = null;
    smoothedHandPos = null;
    activeHandLabel = null;
    thumbsUpDir = 0;
    thumbsUpStartTime = 0;
    thumbsUpFrames = 0;
    thumbsUpLastSeenTime = 0;
    thumbsUpArmed = true;
    clearWebcamOverlay();
}

// Strict, scale-invariant thumbs-up detector (prevents phantom triggers when no hand is shown)
function isThumbsUp(landmarks) {
    const wrist = landmarks[0];
    const indexMcp = landmarks[5];
    const { palmSize } = getPalmMetrics(landmarks);
    if (palmSize < MIN_PALM_SIZE) return false;

    const thumbMCP = landmarks[2];
    const thumbIP = landmarks[3];
    const thumbTip = landmarks[4];
    const thumbExtension = Math.hypot(thumbTip.x - thumbMCP.x, thumbTip.y - thumbMCP.y) / palmSize;
    const thumbRise = (thumbMCP.y - thumbTip.y) / palmSize;
    const thumbFromIndex = Math.hypot(thumbTip.x - indexMcp.x, thumbTip.y - indexMcp.y) / palmSize;
    const highestKnuckleY = Math.min(landmarks[5].y, landmarks[9].y, landmarks[13].y, landmarks[17].y);

    const thumbExtendedUp =
        thumbExtension > 0.40 &&
        thumbRise > 0.30 &&
        thumbFromIndex > 0.48 &&
        thumbTip.y < thumbIP.y - 0.02 * palmSize &&
        thumbIP.y < thumbMCP.y &&
        thumbTip.y < highestKnuckleY;
    if (!thumbExtendedUp) return false;

    const isFingerCurled = (mcpIdx, pipIdx, tipIdx) => {
        const mcp = landmarks[mcpIdx];
        const pip = landmarks[pipIdx];
        const tip = landmarks[tipIdx];
        const pipDist = Math.hypot(wrist.x - pip.x, wrist.y - pip.y);
        const tipDist = Math.hypot(wrist.x - tip.x, wrist.y - tip.y);
        const tipToMcp = Math.hypot(tip.x - mcp.x, tip.y - mcp.y) / palmSize;
        return tipDist < pipDist * 1.18 || tipToMcp < 0.65;
    };

    return (
        isFingerCurled(5, 6, 8) &&
        isFingerCurled(9, 10, 12) &&
        isFingerCurled(13, 14, 16) &&
        isFingerCurled(17, 18, 20)
    );
}

function stopWebcamTracks() {
    if (videoElement.srcObject) {
        videoElement.srcObject.getTracks().forEach((track) => track.stop());
        videoElement.srcObject = null;
    }
}

function setCameraEnabled(enabled) {
    cameraEnabled = enabled;
    cameraToggleBtn.textContent = enabled ? 'Camera: On' : 'Camera: Off';
    cameraToggleBtn.classList.toggle('active', !enabled);
    videoElement.classList.toggle('hidden', !enabled);
    if (webcamOverlay) webcamOverlay.classList.toggle('hidden', !enabled);

    if (!enabled) {
        resetHandTrackingState();
        stopWebcamTracks();
        if (cameraUtils && typeof cameraUtils.stop === 'function') {
            try { cameraUtils.stop(); } catch (_) { /* ignore stop errors */ }
        }
        hideLoadingOverlay();
        setCameraStatus('Camera Off');
        showGestureIndicator('Camera Off');
    } else {
        setCameraStatus('');
        startHandTracking();
    }
}

cameraToggleBtn.addEventListener('click', () => setCameraEnabled(!cameraEnabled));

function startHandTracking() {
    if (typeof Hands === 'undefined' || typeof Camera === 'undefined') {
        hideLoadingOverlay();
        videoElement.classList.add('hidden');
        cameraToggleBtn.textContent = 'Camera: N/A';
        cameraToggleBtn.disabled = true;
        setCameraStatus('Hand tracking unavailable (offline)');
        return;
    }

    if (!handTrackingInitialized) {
        hands = new Hands({
            locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
        });
        hands.setOptions({
            maxNumHands: 2,
            modelComplexity: isMobile ? 0 : 1,
            minDetectionConfidence: isMobile ? 0.68 : 0.72,
            minTrackingConfidence: isMobile ? 0.60 : 0.65
        });

        hands.onResults((results) => {
            if (!cameraEnabled) return;
            hideLoadingOverlay();
            setCameraStatus('');

            const rawLandmarksList = results.multiHandLandmarks || [];
            const rawHandednessList = results.multiHandedness || [];

            // Filter out low-confidence / tiny phantom detections (faces, chairs, lamps, etc.)
            const landmarksList = [];
            const handednessList = [];
            for (let i = 0; i < rawLandmarksList.length; i++) {
                const lm = rawLandmarksList[i];
                const h = rawHandednessList[i];
                if (!h || !h.label) continue;
                const score = typeof h.score === 'number' ? h.score : 1.0;
                if (score < MIN_HAND_SCORE) continue;
                if (getPalmMetrics(lm).palmSize < MIN_PALM_SIZE) continue;
                landmarksList.push(lm);
                handednessList.push(h);
            }

            if (landmarksList.length === 0) {
                resetHandTrackingState();
                return;
            }

            // 1. Check thumbs-up FIRST — requires sustained hold + consecutive frames.
            //    Pauses rotation & zoom so raising your thumb never spins/shifts the scene.
            const now = Date.now();
            let detectedThumbsDir = 0;
            let thumbsIdx = -1;
            for (let h = 0; h < landmarksList.length; h++) {
                const label = handednessList[h].label;
                if (isThumbsUp(landmarksList[h])) {
                    // MediaPipe reports mirrored camera perspective: 'Right' = user's left hand
                    detectedThumbsDir = label === 'Right' ? -1 : (label === 'Left' ? 1 : 0);
                    thumbsIdx = h;
                    break;
                }
            }

            drawWebcamOverlay(landmarksList, handednessList, thumbsIdx);

            if (detectedThumbsDir !== 0) {
                thumbsUpLastSeenTime = now;
                lastHandPos = null;
                smoothedHandPos = null;
                handVelocity.x = 0;
                handVelocity.y = 0;
                if (thumbsUpArmed) {
                    if (thumbsUpDir !== detectedThumbsDir) {
                        thumbsUpDir = detectedThumbsDir;
                        thumbsUpStartTime = now;
                        thumbsUpFrames = 1;
                    } else {
                        thumbsUpFrames++;
                        if (
                            thumbsUpFrames >= THUMBS_UP_MIN_FRAMES &&
                            now - thumbsUpStartTime >= THUMBS_UP_HOLD_MS &&
                            now - lastSwitchTime >= THUMBS_UP_COOLDOWN_MS
                        ) {
                            focusedPlanetIdx = -1;
                            focusTransition = 0;
                            const nextIdx = (currentViewIndex + detectedThumbsDir + PLANET_VIEWS.length) % PLANET_VIEWS.length;
                            if (PLANET_VIEWS[nextIdx].isSolarSystem) resetCameraState(true);
                            switchView(nextIdx);
                            lastSwitchTime = now;
                            thumbsUpArmed = false;
                        }
                    }
                }
                return;
            }

            // Release-to-rearm only after thumbs-up has been absent for the grace window
            if (now - thumbsUpLastSeenTime >= THUMBS_UP_RELEASE_GRACE_MS) {
                thumbsUpDir = 0;
                thumbsUpStartTime = 0;
                thumbsUpFrames = 0;
                thumbsUpArmed = true;
            }

            // 2. Lock onto a consistent hand by handedness to avoid jumps when 2 hands are visible
            let controlIdx = 0;
            if (activeHandLabel !== null) {
                const matchIdx = handednessList.findIndex((h) => h.label === activeHandLabel);
                if (matchIdx >= 0 && matchIdx < landmarksList.length) {
                    controlIdx = matchIdx;
                } else {
                    lastHandPos = null;
                    smoothedHandPos = null;
                    activeHandLabel = handednessList[0].label;
                }
            } else {
                activeHandLabel = handednessList[0].label;
            }

            const landmarks = landmarksList[controlIdx];
            const { palmSize, center } = getPalmMetrics(landmarks);

            // 3. Scale-invariant thumb-index pinch zoom (moves camera ONLY, never shifts orbits)
            const pinchDistance = Math.hypot(landmarks[4].x - landmarks[8].x, landmarks[4].y - landmarks[8].y);
            const normPinch = pinchDistance / palmSize;
            const rawExpansion = Math.max(0, Math.min(2.2, (normPinch - 0.35) * 1.9));
            const isActivelyPinching = Math.abs(rawExpansion - smoothedExpansion) > 0.08;
            smoothedExpansion += (rawExpansion - smoothedExpansion) * (isMobile ? 0.45 : 0.60);
            expansionFactor = smoothedExpansion;

            // 4. Smooth palm-center delta rotation — pause while actively pinching so zooming
            //    never rotates or shifts planets sideways.
            if (isActivelyPinching) {
                lastHandPos = { x: center.x, y: center.y };
                smoothedHandPos = { x: center.x, y: center.y };
                handVelocity.x = 0;
                handVelocity.y = 0;
                return;
            }

            if (smoothedHandPos === null) {
                smoothedHandPos = { x: center.x, y: center.y };
            } else {
                smoothedHandPos.x += (center.x - smoothedHandPos.x) * handEmaAlpha;
                smoothedHandPos.y += (center.y - smoothedHandPos.y) * handEmaAlpha;
            }

            if (lastHandPos !== null) {
                const rawDx = smoothedHandPos.y - lastHandPos.y;    // vertical move   -> X tilt
                const rawDy = -(smoothedHandPos.x - lastHandPos.x); // mirrored horiz  -> Y spin
                if (Math.hypot(rawDx, rawDy) <= handMaxDelta) {
                    if (Math.abs(rawDx) > handDeadZone) {
                        const delta = rawDx * handSensitivity;
                        handRotation.x += delta;
                        const vx = handVelocity.x * 0.5 + delta * 0.5;
                        handVelocity.x = Math.sign(vx) * Math.min(Math.abs(vx), handMaxVelocity);
                    } else {
                        handVelocity.x *= 0.78;
                    }
                    if (Math.abs(rawDy) > handDeadZone) {
                        const delta = rawDy * handSensitivity;
                        handRotation.y += delta;
                        const vy = handVelocity.y * 0.5 + delta * 0.5;
                        handVelocity.y = Math.sign(vy) * Math.min(Math.abs(vy), handMaxVelocity);
                    } else {
                        handVelocity.y *= 0.78;
                    }
                }
            }
            lastHandPos = { x: smoothedHandPos.x, y: smoothedHandPos.y };
        });

        cameraUtils = new Camera(videoElement, {
            onFrame: async () => {
                if (cameraEnabled && hands) {
                    await hands.send({ image: videoElement });
                }
            },
            width: isMobile ? 320 : 640,
            height: isMobile ? 240 : 480,
            facingMode: 'user'
        });
        handTrackingInitialized = true;
    }

    const startPromise = cameraUtils.start();
    if (startPromise && typeof startPromise.catch === 'function') {
        startPromise.catch(() => {
            cameraEnabled = false;
            cameraToggleBtn.textContent = 'Camera: Off';
            cameraToggleBtn.classList.add('active');
            videoElement.classList.add('hidden');
            hideLoadingOverlay();
            setCameraStatus('No camera · Mouse / touch active');
        });
    }
}

switchView(0);
startHandTracking();

setTimeout(() => {
    if (!loadingEl.classList.contains('hidden')) {
        hideLoadingOverlay();
        if (cameraEnabled) setCameraStatus('Waiting for camera · Mouse active');
    }
}, 6000);

// --- 13. ANIMATION LOOP ---
// Planet, moon, and ring particles NEVER change size, color, brightness, or sphere radius
// while zooming or not zooming — only camera distance (and optional orbit spacing) moves.
const clock = new THREE.Clock();
let prevTime = 0;
let ambientTime = 0;
const tempVec = new THREE.Vector3();

function animate() {
    requestAnimationFrame(animate);
    const time = clock.getElapsedTime();
    ambientTime = time;
    const deltaTime = prevTime === 0 ? 1 / 60 : Math.min(time - prevTime, 0.05);
    prevTime = time;

    sharedUniforms.uTime.value = time;

    if (lastHandPos === null && !isMouseDragging) {
        handRotation.x += handVelocity.x;
        handRotation.y += handVelocity.y;
        handVelocity.x *= 0.92;
        handVelocity.y *= 0.92;
    }

    const activeExpansion = Math.max(expansionFactor, touchExpansion);
    const isFocusActive = isSolarSystemView && focusedPlanetIdx >= 0 && focusTransition > FOCUS_ACTIVE_THRESHOLD;
    // Keep orbit positions fixed during zoom — zooming moves ONLY the camera, never shifts planets.
    const orbitScale = 1.0;

    updateOrbits(deltaTime);

    // --- Update Body Layer (Planets, Sun, Rings, Moons — exact positions, zero lag/distortion) ---
    if (isSolarSystemView) {
        orbitLinesGroup.scale.setScalar(orbitScale);
        const ringRotAngle = time * 0.08;

        const moonCentersX = {};
        const moonCentersY = {};
        const moonCentersZ = {};
        const moonCosS = {};
        const moonSinS = {};
        for (const moon of SOLAR_SYSTEM_MOONS) {
            const pIdx = moon.parentIdx;
            const mAngle = moonOrbitAnglesMap[moon.bodyId];
            moonCentersX[moon.bodyId] = bodyPosX[pIdx] * orbitScale + Math.cos(mAngle) * moon.orbitR;
            moonCentersY[moon.bodyId] = bodyPosY[pIdx] * orbitScale;
            moonCentersZ[moon.bodyId] = bodyPosZ[pIdx] * orbitScale + Math.sin(mAngle) * moon.orbitR;
            moonCosS[moon.bodyId] = Math.cos(time * moon.spinSpeed);
            moonSinS[moon.bodyId] = Math.sin(time * moon.spinSpeed);
        }

        for (let i = 0; i < activeBodyCount; i++) {
            const i3 = i * 3;
            const bid = bodyIds[i];

            if (bid >= 0 && bid < BODIES.length) {
                const cosA = bodyCosA[bid];
                const sinA = bodySinA[bid];
                const lx = bodyLocalOffsets[i3];
                const ly = bodyLocalOffsets[i3 + 1];
                const lz = bodyLocalOffsets[i3 + 2];
                bodyPositions[i3] = bodyPosX[bid] * orbitScale + (lx * cosA - lz * sinA);
                bodyPositions[i3 + 1] = bodyPosY[bid] * orbitScale + ly;
                bodyPositions[i3 + 2] = bodyPosZ[bid] * orbitScale + (lx * sinA + lz * cosA);

                if (bid > 0) {
                    const nx = bodyLocalNormals[i3];
                    const nz = bodyLocalNormals[i3 + 2];
                    bodyNormals[i3] = nx * cosA - nz * sinA;
                    bodyNormals[i3 + 1] = bodyLocalNormals[i3 + 1];
                    bodyNormals[i3 + 2] = nx * sinA + nz * cosA;
                }
            } else if (bid === -5) {
                const flatR = bodyBaseRadii[i];
                const newAngle = bodyBaseAngles[i] + ringRotAngle;
                const rotFlatX = Math.cos(newAngle) * flatR;
                const rotFlatZ = Math.sin(newAngle) * flatR;
                const flatY = bodyLocalOffsets[i3 + 1];
                bodyPositions[i3] = bodyPosX[6] * orbitScale + rotFlatX;
                bodyPositions[i3 + 1] = bodyPosY[6] * orbitScale + (flatY * SATURN_TILT_COS - rotFlatZ * SATURN_TILT_SIN);
                bodyPositions[i3 + 2] = bodyPosZ[6] * orbitScale + (flatY * SATURN_TILT_SIN + rotFlatZ * SATURN_TILT_COS);
            } else if (bid <= -6 && bid >= -38) {
                const cosS = moonCosS[bid];
                const sinS = moonSinS[bid];
                const lx = bodyLocalOffsets[i3];
                const lz = bodyLocalOffsets[i3 + 2];
                bodyPositions[i3] = moonCentersX[bid] + (lx * cosS - lz * sinS);
                bodyPositions[i3 + 1] = moonCentersY[bid] + bodyLocalOffsets[i3 + 1];
                bodyPositions[i3 + 2] = moonCentersZ[bid] + (lx * sinS + lz * cosS);

                const nx = bodyLocalNormals[i3];
                const nz = bodyLocalNormals[i3 + 2];
                bodyNormals[i3] = nx * cosS - nz * sinS;
                bodyNormals[i3 + 1] = bodyLocalNormals[i3 + 1];
                bodyNormals[i3 + 2] = nx * sinS + nz * cosS;
            }
        }
        bodyGeometry.attributes.position.needsUpdate = true;
        bodyGeometry.attributes.aNormal.needsUpdate = true;
    } else if (currentPlanetViewMoons.length > 0) {
        // Detail view: main planet particles never move/explode on zoom; only moons orbit cleanly
        const dtScale = Math.min(deltaTime * 60, 3);
        for (let m = 0; m < currentPlanetViewMoons.length; m++) {
            const moonData = currentPlanetViewMoons[m];
            planetViewMoonAngles[m] += moonData.speed * 0.008 * dtScale;
            const angle = planetViewMoonAngles[m];
            const mcx = Math.cos(angle) * moonData.orbitR;
            const mcz = Math.sin(angle) * moonData.orbitR;
            for (let i = moonData.startIdx; i < moonData.endIdx; i++) {
                const i3 = i * 3;
                bodyPositions[i3] = mcx + bodyLocalOffsets[i3];
                bodyPositions[i3 + 1] = bodyLocalOffsets[i3 + 1];
                bodyPositions[i3 + 2] = mcz + bodyLocalOffsets[i3 + 2];
            }
        }
        bodyGeometry.attributes.position.needsUpdate = true;
    }

    // --- Update Glow Layer (Belts, Wandering Stars, Twinkling Starfield) ---
    for (let i = 0; i < activeGlowCount; i++) {
        const i3 = i * 3;
        const bid = glowIds[i];

        if (isSolarSystemView) {
            if (bid === -2) {
                const angle = glowBaseAngles[i] + time * (0.008 + (i % 13) * 0.002);
                const radius = glowBaseRadii[i] * orbitScale;
                glowPositions[i3] = Math.cos(angle) * radius;
                glowPositions[i3 + 1] = glowLocalOffsets[i3 + 1] + Math.sin(time * 0.5 + glowPhases[i]) * 1.5;
                glowPositions[i3 + 2] = Math.sin(angle) * radius;
            } else if (bid === -3) {
                const angle = glowBaseAngles[i] + time * (0.003 + (i % 17) * 0.001);
                const radius = glowBaseRadii[i] * orbitScale;
                glowPositions[i3] = Math.cos(angle) * radius;
                glowPositions[i3 + 1] = glowLocalOffsets[i3 + 1] + Math.sin(time * 0.3 + glowPhases[i]) * 2.0;
                glowPositions[i3 + 2] = Math.sin(angle) * radius;
            } else if (bid === -42) {
                const angle = glowBaseAngles[i] + time * (0.015 + (i % 19) * 0.004);
                const curR = glowBaseRadii[i] * (1 + Math.sin(time * 0.4 + glowPhases[i]) * 0.12);
                glowPositions[i3] = Math.cos(angle) * curR;
                glowPositions[i3 + 1] = glowLocalOffsets[i3 + 1] + Math.sin(time * 0.7 + glowPhases[i]) * 8.0;
                glowPositions[i3 + 2] = Math.sin(angle) * curR;
            } else if (bid === -4) {
                const angle = glowBaseAngles[i] + time * (0.0008 + (i % 11) * 0.0001);
                const radius = glowBaseRadii[i];
                glowPositions[i3] = Math.cos(angle) * radius;
                glowPositions[i3 + 1] = glowLocalOffsets[i3 + 1] + Math.sin(time * 0.2 + glowPhases[i]) * 0.5;
                glowPositions[i3 + 2] = Math.sin(angle) * radius;
            }
        } else if (bid === -4) {
            const angle = glowBaseAngles[i] + time * (0.0008 + (i % 11) * 0.0001);
            const radius = glowBaseRadii[i];
            glowPositions[i3] = Math.cos(angle) * radius;
            glowPositions[i3 + 1] = glowLocalOffsets[i3 + 1] + Math.sin(time * 0.2 + glowPhases[i]) * 0.5;
            glowPositions[i3 + 2] = Math.sin(angle) * radius;
        }
    }
    glowGeometry.attributes.position.needsUpdate = true;

    // --- Camera Positioning (unified gesture zoom & framing across ALL views) ---
    let planetViewCamZ = isMobile ? 180 : 150;
    if (!isSolarSystemView) {
        const view = PLANET_VIEWS[currentViewIndex];
        // Frame large moonless bodies like the Sun comfortably so rotation & zoom match other pages
        planetViewCamZ = Math.max(planetViewCamZ, view.radius * (isMobile ? 4.4 : 3.8));
        if (view && view.moons && view.moons.length > 0) {
            const farthestMoonOrbit = Math.max(...view.moons.map((m) => m.orbitR + m.r));
            planetViewCamZ = Math.max(planetViewCamZ, farthestMoonOrbit * (isMobile ? 2.6 : 2.2));
        }
    }
    const baseCamZ = isSolarSystemView ? DEFAULT_SOLAR_CAM_Z : planetViewCamZ;

    if (isSolarSystemView && focusedPlanetIdx >= 0) {
        focusTransition = Math.min(1, focusTransition + FOCUS_TRANSITION_SPEED);
        const center = getPlanetCenter(focusedPlanetIdx);
        if (center) {
            tempVec.set(center.x, center.y, center.z).applyMatrix4(particleSystem.matrixWorld);
            cameraTargetX = tempVec.x;
            cameraTargetY = tempVec.y;
            const planetR = BODIES[focusedPlanetIdx].r;
            const focusDist = FOCUS_CAM_DISTANCE + planetR * 5;
            const handFocusZoom = Math.min(activeExpansion * 35, 100);
            const rawTargetCamZ = baseCamZ * (1 - focusTransition) + (tempVec.z + focusDist - handFocusZoom) * focusTransition + userZoomOffset;
            const minSafeZ = tempVec.z + planetR * 2.2 + 12;
            const targetCamZ = Math.max(minSafeZ, rawTargetCamZ);

            camera.position.z += (targetCamZ - camera.position.z) * 0.08;
            camera.position.x += (cameraTargetX * focusTransition - camera.position.x) * 0.06;
            camera.position.y += (cameraTargetY * focusTransition - camera.position.y) * 0.06;

            const focusedBody = BODIES[focusedPlanetIdx];
            setTitleTheme(focusedBody.name, focusedBody.accent, 'Focused · Double-click for detail view · Esc to zoom out');
        }
    } else {
        focusTransition = focusTransition > 0.001 ? Math.max(0, focusTransition - FOCUS_TRANSITION_SPEED) : 0;
        // Proportional pinch zoom on ALL pages (Solar System, Sun, and every planet view)
        const handZoomRatio = Math.min(activeExpansion / 2.2, 1.0) * 0.62;
        const gestureHandZoom = baseCamZ * handZoomRatio;
        const minCamZ = isSolarSystemView ? 110 : (PLANET_VIEWS[currentViewIndex].radius * 1.65);
        const targetCamZ = Math.max(minCamZ, baseCamZ + userZoomOffset - gestureHandZoom);
        camera.position.z += (targetCamZ - camera.position.z) * 0.28;
        camera.position.x += (0 - camera.position.x) * 0.12;
        camera.position.y += (0 - camera.position.y) * 0.12;
        if (isSolarSystemView && focusTransition < FOCUS_ACTIVE_THRESHOLD) {
            setTitleTheme('Solar System', '#ffaa44', 'Drag to rotate · Scroll to zoom · Double-click a planet');
        }
    }

    // --- Scene Rotation (identical smooth lerp across ALL pages, including Solar System & Sun) ---
    const baseTiltX = isSolarSystemView ? DEFAULT_SOLAR_TILT_X : 0;
    if (!isFocusActive) {
        ambientSpinY += deltaTime * (isSolarSystemView ? 0.035 : 0.08);
    }
    const targetRotX = handRotation.x + baseTiltX;
    const targetRotY = handRotation.y + ambientSpinY;
    particleSystem.rotation.x += (targetRotX - particleSystem.rotation.x) * 0.28;
    particleSystem.rotation.y += (targetRotY - particleSystem.rotation.y) * 0.28;

    composer.render();
}

animate();
