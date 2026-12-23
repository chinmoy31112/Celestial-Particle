// --- 1. THREE.JS SCENE & POST-PROCESSING SETUP ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x030202);

const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
const maxPixelRatio = isMobile ? 1.5 : 2;

const DEFAULT_SOLAR_CAM_Z = isMobile ? 440 : 335;
const DEFAULT_SOLAR_TILT_X = 0.38; // Elevated 3/4 view looking across the sunlit plane
const FOCUS_CAM_DISTANCE = 32;
const FOCUS_TRANSITION_SPEED = 0.05;
const FOCUS_ACTIVE_THRESHOLD = 0.01;
const SATURN_RING_TILT = 26.7 * Math.PI / 180;
const URANUS_AXIAL_TILT = 1.706; // ~97.8 deg

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 6000);
camera.position.z = DEFAULT_SOLAR_CAM_Z;

const renderer = new THREE.WebGLRenderer({ antialias: !isMobile, alpha: false, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.body.appendChild(renderer.domElement);

const renderScene = new THREE.RenderPass(scene, camera);
const bloomPass = new THREE.UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.36, // crisp solar glow without fogging inner planet detail
    0.34,
    0.78
);
const composer = new THREE.EffectComposer(renderer);
composer.addPass(renderScene);
composer.addPass(bloomPass);

// --- LIGHTING (FOR 3D ROCKY ASTEROID BELTS) ---
const solarPointLight = new THREE.PointLight(0xffe1b3, 2.5, 0, 0);
solarPointLight.position.set(0, 0, 0);
scene.add(solarPointLight);

const warmAmbientLight = new THREE.AmbientLight(0x3a2a1c, 0.82);
scene.add(warmAmbientLight);

// --- UI ELEMENT REFERENCES ---
const planetNameEl = document.getElementById('planet-name');
const viewSubtitleEl = document.getElementById('view-subtitle');
const loadingEl = document.getElementById('loading');
const dismissLoadingBtn = document.getElementById('dismiss-loading');
const gestureIndicatorEl = document.getElementById('gesture-indicator');
const cameraStatusEl = document.getElementById('camera-status');
const cameraToggleBtn = document.getElementById('camera-toggle');
const orbitsToggleBtn = document.getElementById('orbits-toggle');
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

// --- 2. SOLAR SYSTEM & DETAIL VIEW DATA ---
// Photogenic initial orbital angles matching a balanced cinematic composition
const INITIAL_ANGLES = [0, 5.45, 5.75, 2.52, 2.86, 6.08, 1.48, 0.72, 1.02];

const BODIES = [
    { name: 'Sun', kind: 0, orbitR: 0, r: 16, speed: 0, inc: 0, accent: '#ffbb55', atmoColor: 0xffaa33, atmoStrength: 0.5 },
    { name: 'Mercury', kind: 1, orbitR: 38, r: 2.3, speed: 0.48, inc: 0.122, accent: '#c8bcae' },
    { name: 'Venus', kind: 2, orbitR: 62, r: 3.7, speed: 0.35, inc: 0.059, accent: '#f2cf88', atmoColor: 0xf5c878, atmoStrength: 0.42 },
    { name: 'Earth', kind: 3, orbitR: 89, r: 4.3, speed: 0.30, inc: 0.0, accent: '#62b2ff', atmoColor: 0x4ea8ff, atmoStrength: 0.58 },
    { name: 'Mars', kind: 4, orbitR: 118, r: 3.1, speed: 0.24, inc: 0.032, accent: '#ef714c', atmoColor: 0xe67245, atmoStrength: 0.30 },
    { name: 'Jupiter', kind: 5, orbitR: 194, r: 11.2, speed: 0.13, inc: 0.023, accent: '#e3b278', atmoColor: 0xd9a870, atmoStrength: 0.24 },
    { name: 'Saturn', kind: 6, orbitR: 258, r: 9.0, speed: 0.10, inc: 0.044, accent: '#f2dfad', atmoColor: 0xebd29a, atmoStrength: 0.24, hasRings: true },
    { name: 'Uranus', kind: 7, orbitR: 325, r: 6.2, speed: 0.07, inc: 0.014, accent: '#6be6f7', atmoColor: 0x62dff2, atmoStrength: 0.48, tiltZ: URANUS_AXIAL_TILT },
    { name: 'Neptune', kind: 8, orbitR: 392, r: 5.9, speed: 0.05, inc: 0.032, accent: '#5a92ff', atmoColor: 0x3b7bff, atmoStrength: 0.52 }
];

const BODY_TO_PLANET_VIEW = [1, 2, 3, 4, 6, 7, 8, 9, 10];

// All 33 major/named moons preserved from the original project
const SOLAR_SYSTEM_MOONS = [
    // Earth
    { parentIdx: 3, orbitR: 9.5, r: 1.05, orbitSpeed: 0.04, spinSpeed: 0.02, color: 0xb8b4ac },
    // Mars
    { parentIdx: 4, orbitR: 6.5, r: 0.48, orbitSpeed: 0.08, spinSpeed: 0.05, color: 0x8a7660 },
    { parentIdx: 4, orbitR: 9.2, r: 0.38, orbitSpeed: 0.03, spinSpeed: 0.03, color: 0x998874 },
    // Jupiter
    { parentIdx: 5, orbitR: 18.0, r: 1.1, orbitSpeed: 0.10, spinSpeed: 0.06, color: 0xdcc04c },
    { parentIdx: 5, orbitR: 23.0, r: 0.95, orbitSpeed: 0.06, spinSpeed: 0.04, color: 0xd9d2c4 },
    { parentIdx: 5, orbitR: 29.0, r: 1.35, orbitSpeed: 0.04, spinSpeed: 0.035, color: 0x9b8e7e },
    { parentIdx: 5, orbitR: 35.5, r: 1.25, orbitSpeed: 0.025, spinSpeed: 0.025, color: 0x6f6152 },
    // Saturn
    { parentIdx: 6, orbitR: 24.5, r: 0.52, orbitSpeed: 0.12, spinSpeed: 0.05, color: 0xc2beb8 },
    { parentIdx: 6, orbitR: 27.5, r: 0.62, orbitSpeed: 0.08, spinSpeed: 0.045, color: 0xdce4ea },
    { parentIdx: 6, orbitR: 30.8, r: 0.68, orbitSpeed: 0.06, spinSpeed: 0.04, color: 0xd6d4cf },
    { parentIdx: 6, orbitR: 34.4, r: 0.72, orbitSpeed: 0.05, spinSpeed: 0.04, color: 0xcbc7c1 },
    { parentIdx: 6, orbitR: 38.6, r: 0.88, orbitSpeed: 0.035, spinSpeed: 0.035, color: 0xc0bcb4 },
    { parentIdx: 6, orbitR: 47.0, r: 1.38, orbitSpeed: 0.025, spinSpeed: 0.03, color: 0xcc883a },
    { parentIdx: 6, orbitR: 58.0, r: 0.85, orbitSpeed: 0.015, spinSpeed: 0.02, color: 0x5c524a },
    // Uranus
    { parentIdx: 7, orbitR: 12.2, r: 0.56, orbitSpeed: 0.10, spinSpeed: 0.05, color: 0x9b9084 },
    { parentIdx: 7, orbitR: 16.5, r: 0.92, orbitSpeed: 0.07, spinSpeed: 0.04, color: 0xbcb6ae },
    { parentIdx: 7, orbitR: 21.0, r: 0.90, orbitSpeed: 0.05, spinSpeed: 0.03, color: 0x625d56 },
    { parentIdx: 7, orbitR: 26.5, r: 1.25, orbitSpeed: 0.035, spinSpeed: 0.035, color: 0x9c9085 },
    { parentIdx: 7, orbitR: 34.0, r: 1.18, orbitSpeed: 0.025, spinSpeed: 0.025, color: 0x7b6f6a },
    // Neptune
    { parentIdx: 8, orbitR: 11.8, r: 0.44, orbitSpeed: 0.22, spinSpeed: 0.11, color: 0x8e8c8a },
    { parentIdx: 8, orbitR: 13.8, r: 0.46, orbitSpeed: 0.20, spinSpeed: 0.10, color: 0x918f8d },
    { parentIdx: 8, orbitR: 16.0, r: 0.48, orbitSpeed: 0.18, spinSpeed: 0.09, color: 0x949290 },
    { parentIdx: 8, orbitR: 18.2, r: 0.48, orbitSpeed: 0.14, spinSpeed: 0.07, color: 0x92908e },
    { parentIdx: 8, orbitR: 20.6, r: 0.56, orbitSpeed: 0.15, spinSpeed: 0.08, color: 0x989694 },
    { parentIdx: 8, orbitR: 25.0, r: 1.32, orbitSpeed: -0.04, spinSpeed: 0.04, color: 0xd6bfb6 },
    { parentIdx: 8, orbitR: 30.0, r: 0.36, orbitSpeed: 0.10, spinSpeed: 0.05, color: 0x9c9a98 },
    { parentIdx: 8, orbitR: 35.5, r: 1.0, orbitSpeed: 0.12, spinSpeed: 0.06, color: 0x858381 },
    { parentIdx: 8, orbitR: 42.0, r: 0.60, orbitSpeed: 0.008, spinSpeed: 0.01, color: 0xa2a09e },
    { parentIdx: 8, orbitR: 49.0, r: 0.42, orbitSpeed: 0.005, spinSpeed: 0.006, color: 0x949290 },
    { parentIdx: 8, orbitR: 56.0, r: 0.40, orbitSpeed: 0.004, spinSpeed: 0.005, color: 0x92908e },
    { parentIdx: 8, orbitR: 63.0, r: 0.38, orbitSpeed: 0.005, spinSpeed: 0.006, color: 0x908e8c },
    { parentIdx: 8, orbitR: 70.0, r: 0.38, orbitSpeed: 0.003, spinSpeed: 0.004, color: 0x8e8c8a },
    { parentIdx: 8, orbitR: 77.0, r: 0.40, orbitSpeed: 0.002, spinSpeed: 0.003, color: 0x8c8a88 }
];

// Official NASA Science confirmed moon counts
const PLANET_VIEWS = [
    { name: 'Solar System', isSolarSystem: true, accent: '#ffbb55' },
    { name: 'Sun', kind: 0, radius: 62, accent: '#ffbb55', atmoColor: 0xffaa33, atmoStrength: 0.55 },
    { name: 'Mercury', kind: 1, radius: 26, realMoonCount: 0, accent: '#c8bcae' },
    { name: 'Venus', kind: 2, radius: 34, realMoonCount: 0, accent: '#f2cf88', atmoColor: 0xf5c878, atmoStrength: 0.48 },
    {
        name: 'Earth', kind: 3, radius: 36, realMoonCount: 1, accent: '#62b2ff', atmoColor: 0x4ea8ff, atmoStrength: 0.65,
        moons: [
            { name: 'Moon', orbitR: 86, r: 10.2, speed: 0.025, color: 0xb8b4aa, isEarthMoon: true }
        ]
    },
    { name: 'Moon', kind: 9, radius: 38, accent: '#d8d4cc' },
    {
        name: 'Mars', kind: 4, radius: 28, realMoonCount: 2, accent: '#ef714c', atmoColor: 0xe67245, atmoStrength: 0.34,
        moons: [
            { name: 'Phobos', orbitR: 44, r: 3.0, speed: 0.08, color: 0x82705d },
            { name: 'Deimos', orbitR: 62, r: 2.3, speed: 0.03, color: 0x94836f }
        ]
    },
    {
        name: 'Jupiter', kind: 5, radius: 56, realMoonCount: 115, accent: '#e3b278', atmoColor: 0xd9a870, atmoStrength: 0.25,
        moons: [
            { name: 'Io', orbitR: 86, r: 3.8, speed: 0.10, color: 0xdcc04c },
            { name: 'Europa', orbitR: 108, r: 3.2, speed: 0.06, color: 0xdcd5c7 },
            { name: 'Ganymede', orbitR: 134, r: 4.5, speed: 0.04, color: 0x988b7c },
            { name: 'Callisto', orbitR: 164, r: 4.1, speed: 0.025, color: 0x66584b }
        ]
    },
    {
        name: 'Saturn', kind: 6, radius: 48, realMoonCount: 293, hasRings: true, accent: '#f2dfad', atmoColor: 0xebd29a, atmoStrength: 0.26,
        moons: [
            { name: 'Mimas', orbitR: 136, r: 2.0, speed: 0.12, color: 0xc4c0b8 },
            { name: 'Enceladus', orbitR: 154, r: 2.4, speed: 0.08, color: 0xdde5ec },
            { name: 'Tethys', orbitR: 172, r: 2.7, speed: 0.06, color: 0xd6d3ce },
            { name: 'Dione', orbitR: 192, r: 2.7, speed: 0.05, color: 0xcbc7c1 },
            { name: 'Rhea', orbitR: 214, r: 3.2, speed: 0.035, color: 0xc0bcb4 },
            { name: 'Titan', orbitR: 252, r: 5.0, speed: 0.025, color: 0xcc883a },
            { name: 'Iapetus', orbitR: 300, r: 3.0, speed: 0.015, color: 0x5c524a }
        ]
    },
    {
        name: 'Uranus', kind: 7, radius: 40, realMoonCount: 29, accent: '#6be6f7', atmoColor: 0x62dff2, atmoStrength: 0.52, tiltZ: URANUS_AXIAL_TILT,
        moons: [
            { name: 'Miranda', orbitR: 68, r: 2.4, speed: 0.10, color: 0x948c82 },
            { name: 'Ariel', orbitR: 88, r: 3.4, speed: 0.07, color: 0xbcb6ae },
            { name: 'Umbriel', orbitR: 110, r: 3.4, speed: 0.05, color: 0x5c5750 },
            { name: 'Titania', orbitR: 136, r: 4.4, speed: 0.035, color: 0x96897f },
            { name: 'Oberon', orbitR: 162, r: 4.1, speed: 0.025, color: 0x776963 }
        ]
    },
    {
        name: 'Neptune', kind: 8, radius: 38, realMoonCount: 16, accent: '#5a92ff', atmoColor: 0x3b7bff, atmoStrength: 0.56,
        moons: [
            { name: 'Naiad', orbitR: 58, r: 1.7, speed: 0.22, color: 0x8a8886 },
            { name: 'Thalassa', orbitR: 66, r: 1.8, speed: 0.20, color: 0x8c8a88 },
            { name: 'Despina', orbitR: 76, r: 1.9, speed: 0.18, color: 0x8e8c8a },
            { name: 'Galatea', orbitR: 86, r: 1.9, speed: 0.14, color: 0x8b8987 },
            { name: 'Larissa', orbitR: 98, r: 2.1, speed: 0.15, color: 0x92908e },
            { name: 'Hippocamp', orbitR: 112, r: 1.5, speed: 0.10, color: 0x858381 },
            { name: 'Proteus', orbitR: 128, r: 3.4, speed: 0.12, color: 0x888684 },
            { name: 'Triton', orbitR: 152, r: 4.5, speed: -0.04, color: 0xd6bfb6 },
            { name: 'Nereid', orbitR: 184, r: 2.4, speed: 0.008, color: 0x949090 },
            { name: 'Halimede', orbitR: 214, r: 1.7, speed: 0.005, color: 0x8e8c8a },
            { name: 'Sao', orbitR: 242, r: 1.7, speed: 0.004, color: 0x8c8a88 },
            { name: 'Laomedeia', orbitR: 268, r: 1.5, speed: 0.005, color: 0x8a8886 },
            { name: 'Psamathe', orbitR: 294, r: 1.5, speed: 0.003, color: 0x888684 },
            { name: 'Neso', orbitR: 320, r: 1.7, speed: 0.002, color: 0x868482 }
        ]
    }
];

const orbitAngles = INITIAL_ANGLES.slice();
const moonOrbitAngles = SOLAR_SYSTEM_MOONS.map((_, i) => i * 1.9 + 0.5);

// --- 3. SHARED GLSL 3D NOISE & CINEMATIC SHADERS ---
const GLSL_NOISE_3D = `
float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash3(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash3(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash3(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash3(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash3(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash3(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash3(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash3(i + vec3(1.0, 1.0, 1.0));
    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);
    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
}

float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
        v += a * noise3(p);
        p = p * 2.05 + vec3(1.7, 9.2, 3.1);
        a *= 0.5;
    }
    return v;
}
`;

const sharedShaderUniforms = {
    uTime: { value: 0 },
    uSunWorldPos: { value: new THREE.Vector3(0, 0, 0) }
};

function createSunMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: {
            uTime: sharedShaderUniforms.uTime
        },
        vertexShader: `
            varying vec3 vLocalDir;
            varying vec3 vWorldNormal;
            varying vec3 vWorldPos;
            void main() {
                vLocalDir = normalize(position);
                vec4 wp = modelMatrix * vec4(position, 1.0);
                vWorldPos = wp.xyz;
                vWorldNormal = normalize(mat3(modelMatrix) * normal);
                gl_Position = projectionMatrix * viewMatrix * wp;
            }
        `,
        fragmentShader: `
            uniform float uTime;
            varying vec3 vLocalDir;
            varying vec3 vWorldNormal;
            varying vec3 vWorldPos;
            ${GLSL_NOISE_3D}

            void main() {
                vec3 p = vLocalDir * 4.2 + vec3(uTime * 0.04, uTime * 0.025, -uTime * 0.03);
                float q = fbm(p);
                float r = fbm(p + vec3(q * 1.9, -q * 1.4, q * 1.1) + vec3(uTime * 0.02));
                float gran = fbm(vLocalDir * 14.0 - vec3(uTime * 0.05));
                float plasma = clamp(r * 0.72 + gran * 0.35, 0.0, 1.0);

                vec3 darkFlare = vec3(0.88, 0.30, 0.03);
                vec3 midGold   = vec3(1.32, 0.78, 0.16);
                vec3 hotCore   = vec3(1.75, 1.52, 0.92);

                vec3 col = mix(darkFlare, midGold, smoothstep(0.24, 0.56, plasma));
                col = mix(col, hotCore, smoothstep(0.55, 0.84, plasma));

                vec3 viewDir = normalize(cameraPosition - vWorldPos);
                float ndotv = max(dot(normalize(vWorldNormal), viewDir), 0.0);
                float rim = pow(max(1.0 - ndotv, 0.0), 2.4);
                col += vec3(0.58, 0.24, 0.04) * rim;
                // Keep incandescent core center bright
                col *= 0.92 + 0.18 * sqrt(ndotv);

                gl_FragColor = vec4(col, 1.0);
            }
        `
    });
}

function createPlanetMaterial(kind, baseColorHex, atmoColorHex, atmoStrength) {
    return new THREE.ShaderMaterial({
        uniforms: {
            uTime: sharedShaderUniforms.uTime,
            uSunWorldPos: sharedShaderUniforms.uSunWorldPos,
            uKind: { value: kind },
            uBaseColor: { value: new THREE.Color(baseColorHex || 0xb8b4ac) },
            uAtmoColor: { value: new THREE.Color(atmoColorHex || 0x4ea8ff) },
            uAtmoStrength: { value: atmoStrength || 0.0 }
        },
        vertexShader: `
            varying vec3 vLocalDir;
            varying vec3 vWorldNormal;
            varying vec3 vWorldPos;
            void main() {
                vLocalDir = normalize(position);
                vec4 wp = modelMatrix * vec4(position, 1.0);
                vWorldPos = wp.xyz;
                vWorldNormal = normalize(mat3(modelMatrix) * normal);
                gl_Position = projectionMatrix * viewMatrix * wp;
            }
        `,
        fragmentShader: `
            uniform float uTime;
            uniform vec3 uSunWorldPos;
            uniform float uKind;
            uniform vec3 uBaseColor;
            uniform vec3 uAtmoColor;
            uniform float uAtmoStrength;

            varying vec3 vLocalDir;
            varying vec3 vWorldNormal;
            varying vec3 vWorldPos;

            ${GLSL_NOISE_3D}

            void main() {
                vec3 p = vLocalDir;
                float lat = p.y; // -1..1
                float absLat = abs(lat);
                vec3 col = uBaseColor;
                float specMask = 0.0;

                if (uKind > 0.5 && uKind < 1.5) {
                    // Mercury: warm cratered grey-brown rock
                    float n = fbm(p * 5.2);
                    float c = noise3(p * 18.0);
                    vec3 darkRock = vec3(0.28, 0.25, 0.23);
                    vec3 lightRock = vec3(0.68, 0.64, 0.58);
                    col = mix(darkRock, lightRock, smoothstep(0.28, 0.78, n));
                    col *= 0.86 + 0.24 * c;
                } else if (uKind > 1.5 && uKind < 2.5) {
                    // Venus: dense creamy butterscotch swirling clouds
                    float swirl = fbm(vec3(p.x * 2.5, p.y * 5.5, p.z * 2.5) + vec3(uTime * 0.01));
                    float band = fbm(vec3(p.x * 1.4, p.y * 8.0 + swirl * 1.4, p.z * 1.4));
                    vec3 deep = vec3(0.70, 0.53, 0.30);
                    vec3 cream = vec3(0.95, 0.84, 0.61);
                    col = mix(deep, cream, smoothstep(0.22, 0.78, band));
                } else if (uKind > 2.5 && uKind < 3.5) {
                    // Earth: deep sapphire oceans, lush continents, desert belts, ice caps, swirling clouds
                    float cont = fbm(p * 2.8 + vec3(1.2, 0.4, -0.7));
                    float detail = fbm(p * 7.5);
                    float isLand = smoothstep(0.49, 0.53, cont + (detail - 0.5) * 0.14);

                    vec3 oceanDeep = vec3(0.03, 0.15, 0.42);
                    vec3 oceanShallow = vec3(0.07, 0.34, 0.62);
                    vec3 ocean = mix(oceanDeep, oceanShallow, smoothstep(0.32, 0.52, cont));

                    vec3 forest = vec3(0.11, 0.35, 0.14);
                    vec3 desert = vec3(0.68, 0.56, 0.34);
                    float arid = smoothstep(0.12, 0.42, 1.0 - absLat * 2.2) * smoothstep(0.42, 0.68, detail);
                    vec3 land = mix(forest, desert, arid);

                    col = mix(ocean, land, isLand);
                    float polar = smoothstep(0.78, 0.89, absLat + (detail - 0.5) * 0.14);
                    col = mix(col, vec3(0.89, 0.93, 0.97), polar);

                    // Animated cloud wisps
                    vec3 cp = p * 3.8 + vec3(uTime * 0.012, 0.0, -uTime * 0.008);
                    float clouds = fbm(cp + vec3(fbm(cp * 1.4) * 0.8));
                    float cloudAlpha = smoothstep(0.54, 0.74, clouds) * 0.85;
                    col = mix(col, vec3(0.95, 0.97, 1.0), cloudAlpha);
                    specMask = (1.0 - isLand) * (1.0 - polar) * (1.0 - cloudAlpha);
                } else if (uKind > 3.5 && uKind < 4.5) {
                    // Mars: rusty iron oxide, dark basaltic plains, subtle ice caps
                    float n = fbm(p * 3.6 + vec3(-0.5, 0.2, 1.1));
                    float d = fbm(p * 11.0);
                    vec3 rust = vec3(0.76, 0.32, 0.16);
                    vec3 darkBasalt = vec3(0.36, 0.15, 0.09);
                    vec3 ochre = vec3(0.85, 0.48, 0.27);
                    col = mix(darkBasalt, rust, smoothstep(0.34, 0.64, n));
                    col = mix(col, ochre, smoothstep(0.62, 0.84, d) * 0.55);
                    float pole = smoothstep(0.88, 0.95, absLat + (d - 0.5) * 0.08);
                    col = mix(col, vec3(0.90, 0.89, 0.92), pole);
                } else if (uKind > 4.5 && uKind < 5.5) {
                    // Jupiter: turbulent cream, ochre, russet bands + Great Red Spot
                    float turb = fbm(p * 5.2 + vec3(uTime * 0.006, 0.0, 0.0));
                    float yBand = p.y * 10.5 + (turb - 0.5) * 1.45;
                    float bandA = sin(yBand * 3.14159) * 0.5 + 0.5;
                    float bandB = sin(yBand * 1.7 + 1.3) * 0.5 + 0.5;
                    vec3 cream = vec3(0.88, 0.81, 0.68);
                    vec3 ochre = vec3(0.76, 0.54, 0.33);
                    vec3 russet = vec3(0.56, 0.31, 0.18);
                    col = mix(russet, ochre, smoothstep(0.18, 0.62, bandA));
                    col = mix(col, cream, smoothstep(0.45, 0.86, bandB * 0.7 + bandA * 0.45));

                    // Great Red Spot
                    vec3 spotDir = normalize(vec3(0.65, -0.34, 0.68));
                    vec3 diff = p - spotDir;
                    float spotDist = length(vec2(diff.x * 0.75 + diff.z * 0.3, diff.y * 1.65));
                    float spot = 1.0 - smoothstep(0.08, 0.24, spotDist);
                    vec3 redSpot = mix(vec3(0.78, 0.26, 0.15), vec3(0.90, 0.48, 0.28), turb);
                    col = mix(col, redSpot, spot * 0.92);
                } else if (uKind > 5.5 && uKind < 6.5) {
                    // Saturn: smooth golden champagne bands
                    float turb = fbm(p * 4.0) - 0.5;
                    float yBand = p.y * 12.0 + turb * 0.55;
                    float b1 = sin(yBand * 2.5) * 0.5 + 0.5;
                    float b2 = cos(yBand * 1.2 + 0.8) * 0.5 + 0.5;
                    vec3 pale = vec3(0.90, 0.83, 0.65);
                    vec3 warm = vec3(0.74, 0.61, 0.42);
                    col = mix(warm, pale, smoothstep(0.2, 0.82, b1 * 0.6 + b2 * 0.4));
                    col *= mix(1.0, 0.84, smoothstep(0.72, 0.98, absLat));
                } else if (uKind > 6.5 && uKind < 7.5) {
                    // Uranus: silky pale cyan-aqua ice giant
                    float b = fbm(vec3(p.x * 1.6, p.y * 5.0, p.z * 1.6));
                    vec3 c1 = vec3(0.42, 0.80, 0.86);
                    vec3 c2 = vec3(0.62, 0.90, 0.94);
                    col = mix(c1, c2, smoothstep(0.3, 0.78, b * 0.6 + (1.0 - absLat) * 0.4));
                } else if (uKind > 7.5 && uKind < 8.5) {
                    // Neptune: vivid cobalt/azure blue with wispy methane bands & Dark Spot
                    float turb = fbm(p * 4.2 + vec3(uTime * 0.008, 0.0, 0.0));
                    float band = sin((p.y * 8.0 + turb * 0.9) * 2.2) * 0.5 + 0.5;
                    vec3 deepBlue = vec3(0.11, 0.28, 0.74);
                    vec3 brightBlue = vec3(0.24, 0.52, 0.94);
                    col = mix(deepBlue, brightBlue, smoothstep(0.22, 0.82, band));
                    float wisp = smoothstep(0.66, 0.84, fbm(vec3(p.x * 2.2, p.y * 10.0, p.z * 2.2)));
                    col = mix(col, vec3(0.72, 0.86, 1.0), wisp * 0.36);
                    vec3 dsDir = normalize(vec3(0.45, -0.25, 0.86));
                    float ds = 1.0 - smoothstep(0.06, 0.18, length((p - dsDir) * vec3(0.85, 1.5, 0.85)));
                    col = mix(col, vec3(0.06, 0.14, 0.46), ds * 0.65);
                } else if (uKind > 8.5 && uKind < 9.5) {
                    // Earth's Moon: realistic maria, highlands, craters & ray streaks
                    float mare = fbm(p * 2.8 + vec3(0.7, -0.3, 0.5));
                    float crater = fbm(p * 14.0);
                    vec3 darkMare = vec3(0.32, 0.31, 0.30);
                    vec3 highland = vec3(0.72, 0.70, 0.66);
                    col = mix(darkMare, highland, smoothstep(0.38, 0.62, mare));
                    col *= 0.82 + 0.32 * crater;
                    vec3 tycho = normalize(vec3(-0.35, -0.78, 0.52));
                    float td = length(p - tycho);
                    float ray = smoothstep(0.18, 0.0, td) + smoothstep(0.55, 0.1, td) * smoothstep(0.62, 0.82, abs(sin(atan(p.y - tycho.y, p.x - tycho.x + 0.0001) * 9.0))) * 0.45;
                    col = mix(col, vec3(0.86, 0.84, 0.80), clamp(ray * 0.65, 0.0, 0.7));
                } else {
                    // General rocky/icy moon
                    float n = fbm(p * 6.5);
                    col = uBaseColor * (0.70 + 0.52 * n);
                }

                // Real Sun-direction day/night crescent lighting
                vec3 N = normalize(vWorldNormal);
                vec3 L = normalize(uSunWorldPos - vWorldPos);
                vec3 V = normalize(cameraPosition - vWorldPos);
                float ndotl = dot(N, L);
                float diffuse = smoothstep(-0.14, 0.92, ndotl);
                float nightAmbient = 0.07;

                // Subtle warm sunlight tint on the lit hemisphere
                vec3 sunTint = vec3(1.06, 0.99, 0.90);
                vec3 lit = col * (sunTint * diffuse * 1.12 + vec3(0.28, 0.25, 0.32) * nightAmbient);

                // Ocean specular glint on Earth
                if (specMask > 0.01 && ndotl > 0.0) {
                    vec3 H = normalize(L + V);
                    float spec = pow(max(dot(N, H), 0.0), 42.0) * specMask * diffuse;
                    lit += vec3(0.95, 0.92, 0.82) * spec * 0.6;
                }

                // Sunlit atmospheric Fresnel rim glow
                if (uAtmoStrength > 0.01) {
                    float rim = pow(max(1.0 - max(dot(N, V), 0.0), 0.0), 3.1);
                    float sunSide = smoothstep(-0.35, 0.65, ndotl);
                    lit += uAtmoColor * rim * uAtmoStrength * (0.20 + 0.80 * sunSide);
                }

                gl_FragColor = vec4(lit, 1.0);
            }
        `
    });
}

function createAtmosphereHaloMaterial(colorHex, strength) {
    return new THREE.ShaderMaterial({
        uniforms: {
            uColor: { value: new THREE.Color(colorHex) },
            uStrength: { value: strength },
            uSunWorldPos: sharedShaderUniforms.uSunWorldPos
        },
        vertexShader: `
            varying vec3 vWorldNormal;
            varying vec3 vWorldPos;
            void main() {
                vec4 wp = modelMatrix * vec4(position, 1.0);
                vWorldPos = wp.xyz;
                vWorldNormal = normalize(mat3(modelMatrix) * normal);
                gl_Position = projectionMatrix * viewMatrix * wp;
            }
        `,
        fragmentShader: `
            uniform vec3 uColor;
            uniform float uStrength;
            uniform vec3 uSunWorldPos;
            varying vec3 vWorldNormal;
            varying vec3 vWorldPos;
            void main() {
                vec3 N = normalize(vWorldNormal);
                vec3 V = normalize(cameraPosition - vWorldPos);
                vec3 L = normalize(uSunWorldPos - vWorldPos);
                float fresnel = pow(max(0.62 - dot(N, V), 0.0), 3.2);
                float sunSide = smoothstep(-0.3, 0.7, dot(-N, L));
                float alpha = fresnel * uStrength * (0.18 + 0.82 * sunSide);
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
    });
}

function createSaturnRingMaterial(innerR, outerR, planetRadius) {
    return new THREE.ShaderMaterial({
        uniforms: {
            uInnerR: { value: innerR },
            uOuterR: { value: outerR },
            uPlanetRadius: { value: planetRadius },
            uPlanetCenter: { value: new THREE.Vector3(0, 0, 0) },
            uSunWorldPos: sharedShaderUniforms.uSunWorldPos
        },
        vertexShader: `
            varying vec3 vLocalPos;
            varying vec3 vWorldPos;
            void main() {
                vLocalPos = position;
                vec4 wp = modelMatrix * vec4(position, 1.0);
                vWorldPos = wp.xyz;
                gl_Position = projectionMatrix * viewMatrix * wp;
            }
        `,
        fragmentShader: `
            uniform float uInnerR;
            uniform float uOuterR;
            uniform float uPlanetRadius;
            uniform vec3 uPlanetCenter;
            uniform vec3 uSunWorldPos;
            varying vec3 vLocalPos;
            varying vec3 vWorldPos;

            void main() {
                float r = length(vLocalPos.xy);
                float t = clamp((r - uInnerR) / (uOuterR - uInnerR), 0.0, 1.0);

                // Multi-band ring structure: C (faint), B (bright), Cassini Gap, A (medium), Encke Gap, F
                float bands = 0.65 + 0.20 * sin(t * 95.0) + 0.10 * sin(t * 240.0) + 0.08 * cos(t * 38.0);
                float cRing = smoothstep(0.0, 0.16, t) * 0.42;
                float bRing = smoothstep(0.16, 0.24, t) * (1.0 - smoothstep(0.54, 0.57, t)) * 0.96;
                float aRing = smoothstep(0.61, 0.64, t) * (1.0 - smoothstep(0.92, 0.99, t)) * 0.72;
                float encke = 1.0 - smoothstep(0.82, 0.835, t) * (1.0 - smoothstep(0.845, 0.86, t)) * 0.88;
                float fRing = smoothstep(0.965, 0.975, t) * (1.0 - smoothstep(0.985, 0.995, t)) * 0.45;
                float alpha = clamp((cRing + bRing + aRing) * encke + fRing, 0.0, 1.0) * (0.72 + 0.28 * bands);
                if (alpha < 0.03) discard;

                vec3 warmInner = vec3(0.58, 0.49, 0.37);
                vec3 goldMid   = vec3(0.92, 0.83, 0.66);
                vec3 paleOuter = vec3(0.76, 0.70, 0.58);
                vec3 col = mix(warmInner, goldMid, smoothstep(0.08, 0.45, t));
                col = mix(col, paleOuter, smoothstep(0.55, 0.92, t));
                col *= bands;

                // Real circular planet shadow cast across the rings behind Saturn
                vec3 toSun = normalize(uSunWorldPos - vWorldPos);
                vec3 rel = vWorldPos - uPlanetCenter;
                float proj = dot(rel, toSun);
                float shadow = 1.0;
                if (proj < 0.0) {
                    vec3 perp = rel - toSun * proj;
                    float d = length(perp);
                    shadow = mix(0.14, 1.0, smoothstep(uPlanetRadius * 0.95, uPlanetRadius * 1.08, d));
                }

                gl_FragColor = vec4(col * shadow * vec3(1.04, 0.97, 0.88), alpha * 0.92);
            }
        `,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false
    });
}

// --- 4. SOLAR CORONA GLOW TEXTURES ---
function createGlowTexture(stops) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(256, 256, 0, 256, 256, 256);
    for (const [offset, color] of stops) {
        grad.addColorStop(offset, color);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    return new THREE.CanvasTexture(canvas);
}

const outerCoronaTex = createGlowTexture([
    [0.00, 'rgba(255, 224, 150, 0.60)'],
    [0.14, 'rgba(255, 168, 72, 0.34)'],
    [0.34, 'rgba(182, 102, 34, 0.16)'],
    [0.62, 'rgba(92, 48, 16, 0.06)'],
    [1.00, 'rgba(0, 0, 0, 0)']
]);

const innerCoronaTex = createGlowTexture([
    [0.00, 'rgba(255, 250, 220, 0.95)'],
    [0.22, 'rgba(255, 200, 96, 0.62)'],
    [0.48, 'rgba(255, 128, 32, 0.22)'],
    [1.00, 'rgba(0, 0, 0, 0)']
]);

function addSolarCorona(parent, sunRadius) {
    const inner = new THREE.Sprite(new THREE.SpriteMaterial({
        map: innerCoronaTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
    }));
    inner.scale.set(sunRadius * 4.4, sunRadius * 4.4, 1);
    parent.add(inner);

    const outer = new THREE.Sprite(new THREE.SpriteMaterial({
        map: outerCoronaTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
    }));
    outer.scale.set(sunRadius * 22.0, sunRadius * 22.0, 1);
    parent.add(outer);
}

// --- 5. ROCKY ASTEROID BELTS, WARM DUST HALO & PINPOINT STARS ---
function createRockyGeometry() {
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const n = 0.72 + 0.45 * Math.abs(Math.sin(x * 3.1 + y * 2.3 + z * 4.7));
        pos.setXYZ(i, x * n, y * n * 0.85, z * n);
    }
    geo.computeVertexNormals();
    return geo;
}

function buildInstancedBelt(count, rMin, rMax, ySpread, minScale, maxScale, paletteHex) {
    const geo = createRockyGeometry();
    const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.06,
        flatShading: true
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();

    for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const clump = Math.sin(a * 5.0) * 3.5 + Math.sin(a * 11.0) * 2.0;
        const r = rMin + Math.random() * (rMax - rMin) + clump * 0.6;
        const y = (Math.random() - 0.5) * ySpread;
        dummy.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
        dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);

        // Occasional larger foreground boulder for cinematic depth
        const isHero = Math.random() > 0.985;
        const s = isHero
            ? maxScale * (1.8 + Math.random() * 1.4)
            : minScale + Math.random() * (maxScale - minScale);
        dummy.scale.set(s * (0.8 + Math.random() * 0.5), s * (0.7 + Math.random() * 0.5), s * (0.8 + Math.random() * 0.5));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        c.setHex(paletteHex[Math.floor(Math.random() * paletteHex.length)]);
        c.multiplyScalar(0.75 + Math.random() * 0.45);
        mesh.setColorAt(i, c);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
}

function buildWarmDustRing(count, rMin, rMax, ySpread, alphaScale, coolTint = false) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const siz = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const a = Math.random() * Math.PI * 2;
        const r = rMin + Math.random() * (rMax - rMin) + Math.sin(a * 4.0) * 4.0;
        pos[i3] = Math.cos(a) * r;
        pos[i3 + 1] = (Math.random() - 0.5) * ySpread;
        pos[i3 + 2] = Math.sin(a) * r;
        const tone = 0.65 + Math.random() * 0.35;
        if (coolTint && Math.random() < 0.55) {
            col[i3] = 0.66 * tone;
            col[i3 + 1] = 0.78 * tone;
            col[i3 + 2] = 0.94 * tone;
        } else {
            col[i3] = 0.92 * tone;
            col[i3 + 1] = 0.68 * tone;
            col[i3 + 2] = 0.38 * tone;
        }
        siz[i] = 1.8 + Math.random() * 3.0;
    }

    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(siz, 1));

    const mat = new THREE.ShaderMaterial({
        uniforms: {
            uAlpha: { value: alphaScale },
            uPixelRatio: { value: Math.min(window.devicePixelRatio, maxPixelRatio) }
        },
        vertexShader: `
            attribute float size;
            uniform float uPixelRatio;
            varying vec3 vColor;
            void main() {
                vColor = color;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_PointSize = clamp(size * uPixelRatio * (420.0 / max(20.0, -mv.z)), 1.6 * uPixelRatio, 12.0);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: `
            uniform float uAlpha;
            varying vec3 vColor;
            void main() {
                float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
                if (r > 1.0) discard;
                float a = exp(-r * r * 4.5) * uAlpha;
                gl_FragColor = vec4(vColor, a);
            }
        `,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });

    return new THREE.Points(geo, mat);
}

function buildScatteredAsteroids(count, rMin, rMax, minScale, maxScale) {
    const geo = createRockyGeometry();
    const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.9,
        metalness: 0.08,
        flatShading: true
    });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    const c = new THREE.Color();
    const palette = [0x9c8266, 0x7b7570, 0xb09678, 0x6f7f94, 0x8d6e54, 0xc4b096];

    for (let i = 0; i < count; i++) {
        const dist = rMin + Math.random() * (rMax - rMin);
        const a = Math.random() * Math.PI * 2;
        const elev = (Math.random() - 0.5) * Math.PI * 0.92;
        dummy.position.set(
            dist * Math.cos(elev) * Math.cos(a),
            dist * Math.sin(elev),
            dist * Math.cos(elev) * Math.sin(a)
        );
        dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
        const s = minScale + Math.random() * (maxScale - minScale);
        dummy.scale.set(s * (0.8 + Math.random() * 0.5), s * (0.7 + Math.random() * 0.5), s * (0.8 + Math.random() * 0.5));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);

        c.setHex(palette[Math.floor(Math.random() * palette.length)]);
        c.multiplyScalar(0.85 + Math.random() * 0.45);
        mesh.setColorAt(i, c);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
}

function buildStarfield(count, minR, maxR) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const siz = new Float32Array(count);
    const pha = new Float32Array(count);
    const bandTilt = 0.48;
    const cosT = Math.cos(bandTilt);
    const sinT = Math.sin(bandTilt);

    for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const r = minR + Math.random() * (maxR - minR);
        const th = Math.random() * Math.PI * 2;
        // 42% clustered along a tilted Milky Way galactic band for rich zoomed-out depth
        const inBand = Math.random() < 0.42;
        let x, y, z;
        if (inBand) {
            const bandLat = (Math.random() - 0.5) * (Math.random() * 0.55);
            const bx = r * Math.cos(bandLat) * Math.cos(th);
            const by = r * Math.sin(bandLat);
            const bz = r * Math.cos(bandLat) * Math.sin(th);
            x = bx;
            y = by * cosT - bz * sinT;
            z = by * sinT + bz * cosT;
        } else {
            const ph = Math.acos(2 * Math.random() - 1);
            x = r * Math.sin(ph) * Math.cos(th);
            y = r * Math.cos(ph);
            z = r * Math.sin(ph) * Math.sin(th);
        }
        pos[i3] = x; pos[i3 + 1] = y; pos[i3 + 2] = z;

        const t = Math.random();
        let cr = 1.0, cg = 0.96, cb = 0.90;
        if (t < 0.25) { cr = 1.0; cg = 0.86; cb = 0.66; }       // warm gold-white
        else if (t < 0.48) { cr = 0.78; cg = 0.88; cb = 1.0; }  // pale blue-white
        else if (t < 0.56) { cr = 1.0; cg = 0.70; cb = 0.46; }  // soft orange giant
        const isMega = Math.random() > 0.988;
        const isBright = !isMega && Math.random() > 0.93;
        const br = isMega
            ? (1.15 + Math.random() * 0.35)
            : (isBright ? (0.78 + Math.random() * 0.32) : (0.30 + Math.random() * 0.42));
        col[i3] = cr * br; col[i3 + 1] = cg * br; col[i3 + 2] = cb * br;
        siz[i] = isMega ? (4.5 + Math.random() * 2.2) : (isBright ? (2.6 + Math.random() * 1.4) : (1.1 + Math.random() * 1.2));
        pha[i] = Math.random() * Math.PI * 20;
    }

    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(siz, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(pha, 1));

    const mat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: sharedShaderUniforms.uTime,
            uPixelRatio: { value: Math.min(window.devicePixelRatio, maxPixelRatio) }
        },
        vertexShader: `
            attribute float size;
            attribute float aPhase;
            uniform float uTime;
            uniform float uPixelRatio;
            varying vec3 vColor;
            void main() {
                float tw = 0.78 + 0.22 * sin(uTime * 1.6 + aPhase);
                vColor = color * tw;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_PointSize = clamp(size * uPixelRatio, 1.0, 7.0);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: `
            varying vec3 vColor;
            void main() {
                float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
                if (r > 1.0) discard;
                float a = exp(-r * r * 5.0);
                gl_FragColor = vec4(vColor, a);
            }
        `,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });

    return new THREE.Points(geo, mat);
}

// --- 6. BUILD SCENE GROUPS (SOLAR SYSTEM & DETAIL VIEW) ---
const systemRoot = new THREE.Group();
scene.add(systemRoot);

const starfield = buildStarfield(isMobile ? 7000 : 14000, 1250, 3400);
systemRoot.add(starfield);

const solarGroup = new THREE.Group();
systemRoot.add(solarGroup);

const detailGroup = new THREE.Group();
detailGroup.visible = false;
systemRoot.add(detailGroup);

const orbitLinesGroup = new THREE.Group();
orbitLinesGroup.visible = false; // Clean cinematic look by default; toggle with Orbits button or 'O'
solarGroup.add(orbitLinesGroup);

// Solar System planets, Sun corona, Saturn rings, moons, and belts
const solarBodyGroups = [];
const solarBodyMeshes = [];
const solarMoonMeshes = [];
let solarSaturnRingMat = null;

function buildSolarSystemObjects() {
    const segW = isMobile ? 40 : 64;
    const segH = isMobile ? 30 : 48;
    const orbitMat = new THREE.LineBasicMaterial({
        color: 0xc99c62,
        transparent: true,
        opacity: 0.22,
        depthWrite: false
    });

    for (let b = 0; b < BODIES.length; b++) {
        const body = BODIES[b];
        const holder = new THREE.Group();
        if (body.tiltZ) holder.rotation.z = body.tiltZ;

        const geo = new THREE.SphereGeometry(body.r, segW, segH);
        const mat = b === 0
            ? createSunMaterial()
            : createPlanetMaterial(body.kind, undefined, body.atmoColor, body.atmoStrength);
        const mesh = new THREE.Mesh(geo, mat);
        holder.add(mesh);

        if (b === 0) {
            addSolarCorona(holder, body.r);
        } else if (body.atmoStrength > 0.25) {
            const halo = new THREE.Mesh(
                new THREE.SphereGeometry(body.r * 1.11, 32, 24),
                createAtmosphereHaloMaterial(body.atmoColor, body.atmoStrength * 0.65)
            );
            holder.add(halo);
        }

        if (body.hasRings) {
            const innerR = body.r * 1.32;
            const outerR = body.r * 2.48;
            solarSaturnRingMat = createSaturnRingMaterial(innerR, outerR, body.r);
            const ringMesh = new THREE.Mesh(new THREE.RingGeometry(innerR, outerR, 128), solarSaturnRingMat);
            ringMesh.rotation.x = Math.PI / 2 + SATURN_RING_TILT;
            holder.add(ringMesh);
        }

        solarGroup.add(holder);
        solarBodyGroups.push(holder);
        solarBodyMeshes.push(mesh);

        if (b > 0) {
            const pts = [];
            const incSin = Math.sin(body.inc || 0);
            for (let s = 0; s < 160; s++) {
                const a = (s / 160) * Math.PI * 2;
                pts.push(new THREE.Vector3(Math.cos(a) * body.orbitR, Math.sin(a) * body.orbitR * incSin, Math.sin(a) * body.orbitR));
            }
            orbitLinesGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), orbitMat));
        }
    }

    // All 33 moons with real Sun-direction lighting (slightly boosted scale for clear visibility)
    const moonGeo = new THREE.SphereGeometry(1, isMobile ? 16 : 24, isMobile ? 12 : 18);
    for (let i = 0; i < SOLAR_SYSTEM_MOONS.length; i++) {
        const m = SOLAR_SYSTEM_MOONS[i];
        const mMat = createPlanetMaterial(i === 0 ? 9 : 10, m.color, 0x000000, 0.0);
        const mMesh = new THREE.Mesh(moonGeo, mMat);
        mMesh.scale.setScalar(m.r * 1.18);
        solarGroup.add(mMesh);
        solarMoonMeshes.push(mMesh);
    }

    // 3D Sunlit Rocky Belts, Deep-Space Asteroids & Multi-Layer Dust Halos
    const mainBelt = buildInstancedBelt(
        isMobile ? 1400 : 2800,
        134, 174, 12,
        0.42, 1.45,
        [0x9a7d5e, 0x7c644b, 0xae8e6b, 0x6b5641, 0xbda07b]
    );
    solarGroup.add(mainBelt);

    const outerBelt = buildInstancedBelt(
        isMobile ? 1100 : 2400,
        410, 585, 28,
        0.65, 2.2,
        [0x8f8376, 0x77706a, 0xa89888, 0x7f93a8, 0xb8a896]
    );
    solarGroup.add(outerBelt);

    const scatteredBelt = buildScatteredAsteroids(
        isMobile ? 320 : 650,
        560, 940,
        0.9, 2.6
    );
    solarGroup.add(scatteredBelt);

    const mainDust = buildWarmDustRing(isMobile ? 3500 : 7500, 124, 184, 12, 0.30, false);
    const outerDust = buildWarmDustRing(isMobile ? 3200 : 7000, 398, 598, 30, 0.24, true);
    const innerDust = buildWarmDustRing(isMobile ? 1200 : 2600, 28, 120, 7, 0.18, false);
    solarGroup.add(mainDust, outerDust, innerDust);

    return { mainBelt, outerBelt, scatteredBelt, mainDust, outerDust, innerDust };
}

const beltRefs = buildSolarSystemObjects();

// Detail View Builder
let detailPlanetMesh = null;
let detailMoonMeshes = [];
let detailMoonAngles = [];
let detailMoonOrbitGroup = new THREE.Group();
let detailSaturnRingMat = null;
let currentDetailMoons = [];
const detailSunPos = new THREE.Vector3(240, 110, 180);

function clearDetailGroup() {
    const disposedMats = new Set();
    while (detailGroup.children.length > 0) {
        const obj = detailGroup.children.pop();
        obj.traverse((child) => {
            if (child.geometry) child.geometry.dispose();
            if (child.material && !Array.isArray(child.material) && !disposedMats.has(child.material)) {
                if (child.material.map !== innerCoronaTex && child.material.map !== outerCoronaTex) {
                    child.material.dispose();
                    disposedMats.add(child.material);
                }
            }
        });
    }
    detailPlanetMesh = null;
    detailMoonMeshes = [];
    detailMoonAngles = [];
    detailMoonOrbitGroup = null;
    detailSaturnRingMat = null;
    currentDetailMoons = [];
}

function buildDetailView(view) {
    clearDetailGroup();

    const holder = new THREE.Group();
    if (view.tiltZ) holder.rotation.z = view.tiltZ;

    const geo = new THREE.SphereGeometry(view.radius, isMobile ? 48 : 72, isMobile ? 36 : 54);
    const mat = view.kind === 0
        ? createSunMaterial()
        : createPlanetMaterial(view.kind, undefined, view.atmoColor, view.atmoStrength);
    detailPlanetMesh = new THREE.Mesh(geo, mat);
    holder.add(detailPlanetMesh);

    if (view.kind === 0) {
        addSolarCorona(holder, view.radius);
    } else if (view.atmoStrength > 0.2) {
        const halo = new THREE.Mesh(
            new THREE.SphereGeometry(view.radius * 1.11, 40, 32),
            createAtmosphereHaloMaterial(view.atmoColor, view.atmoStrength * 0.68)
        );
        holder.add(halo);
    }

    if (view.hasRings) {
        const innerR = view.radius * 1.32;
        const outerR = view.radius * 2.52;
        detailSaturnRingMat = createSaturnRingMaterial(innerR, outerR, view.radius);
        const ring = new THREE.Mesh(new THREE.RingGeometry(innerR, outerR, 144), detailSaturnRingMat);
        ring.rotation.x = Math.PI / 2 + SATURN_RING_TILT;
        holder.add(ring);
    }

    detailGroup.add(holder);

    // Moons + subtle orbit rings
    const moons = view.moons || [];
    currentDetailMoons = moons;
    detailMoonOrbitGroup = new THREE.Group();
    detailMoonOrbitGroup.visible = orbitsVisible && moons.length > 0;
    const mOrbitMat = new THREE.LineBasicMaterial({ color: 0xc99c62, transparent: true, opacity: 0.22, depthWrite: false });

    for (let i = 0; i < moons.length; i++) {
        const m = moons[i];
        const angle = (Math.PI * 2 * i / Math.max(1, moons.length)) + 0.6;
        detailMoonAngles.push(angle);
        const mMat = createPlanetMaterial(m.isEarthMoon ? 9 : 10, m.color, 0x000000, 0.0);
        const mMesh = new THREE.Mesh(new THREE.SphereGeometry(m.r, 24, 18), mMat);
        mMesh.position.set(Math.cos(angle) * m.orbitR, 0, Math.sin(angle) * m.orbitR);
        detailGroup.add(mMesh);
        detailMoonMeshes.push(mMesh);

        const pts = [];
        for (let s = 0; s < 128; s++) {
            const a = (s / 128) * Math.PI * 2;
            pts.push(new THREE.Vector3(Math.cos(a) * m.orbitR, 0, Math.sin(a) * m.orbitR));
        }
        detailMoonOrbitGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), mOrbitMat));
    }
    detailGroup.add(detailMoonOrbitGroup);

    const moonCount = typeof view.realMoonCount === 'number' ? view.realMoonCount : null;
    const moonHint = moonCount !== null ? ` · ${moonCount} moon${moonCount === 1 ? '' : 's'}` : '';
    setTitleTheme(view.name, view.accent || '#ffbb55', `Detail view${moonHint} · Double-click to return`);
}

// --- 7. VIEW SWITCHING & NAVIGATION BAR ---
let currentViewIndex = 0;
let isSolarSystemView = true;
let orbitsVisible = false;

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

function setOrbitsVisible(visible) {
    orbitsVisible = visible;
    orbitLinesGroup.visible = isSolarSystemView && visible;
    if (detailMoonOrbitGroup) detailMoonOrbitGroup.visible = !isSolarSystemView && visible && currentDetailMoons.length > 0;
    if (orbitsToggleBtn) {
        orbitsToggleBtn.textContent = visible ? 'Orbits: On' : 'Orbits: Off';
        orbitsToggleBtn.classList.toggle('active', visible);
    }
}

// --- 8. INPUT & VIEW STATE ---
let handRotation = { x: 0, y: 0 };
let handVelocity = { x: 0, y: 0 };
let ambientSpinY = 0;
let lastHandPos = null;
let smoothedHandPos = null;
let activeHandLabel = null;
const handEmaAlpha = isMobile ? 0.34 : 0.40;
const handDeadZone = isMobile ? 0.0038 : 0.0028;
const handSensitivity = isMobile ? 16 : 20;
const handMaxDelta = 0.32;
const handMaxVelocity = 0.22;
const THUMBS_UP_HOLD_MS = 200;
const THUMBS_UP_MIN_FRAMES = 3;
const THUMBS_UP_RELEASE_GRACE_MS = 120;
const THUMBS_UP_COOLDOWN_MS = 550;
const MIN_HAND_SCORE = 0.70;
const MIN_PALM_SIZE = 0.06;
let thumbsUpDir = 0;
let thumbsUpStartTime = 0;
let thumbsUpFrames = 0;
let thumbsUpLastSeenTime = 0;
let thumbsUpArmed = true;

let expansionFactor = 0;
let smoothedExpansion = 0;
let prevNormPinch = null;
let gestureZoomActive = false;
let touchExpansion = 0;
let userZoomOffset = 0;
let lastSwitchTime = 0;

let focusedPlanetIdx = -1;
let focusTransition = 0;
let focusBeforeClick = -1;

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
    prevNormPinch = null;
    gestureZoomActive = false;
    if (resetFocus) {
        focusedPlanetIdx = -1;
        focusTransition = 0;
    }
}

function getDetailBaseCamZ(view) {
    let base = Math.max(isMobile ? 170 : 140, view.radius * (isMobile ? 4.3 : 3.6));
    if (view.moons && view.moons.length > 0) {
        const farthest = Math.max(...view.moons.map((m) => m.orbitR + m.r));
        base = Math.max(base, farthest * (isMobile ? 2.5 : 2.1));
    }
    return base;
}

function getZoomRange(view) {
    if (isSolarSystemView) {
        return {
            baseZ: DEFAULT_SOLAR_CAM_Z,
            minZ: 42,
            maxGestureZ: isMobile ? 1120 : 920
        };
    }
    const baseZ = getDetailBaseCamZ(view);
    return {
        baseZ,
        minZ: view.radius * 1.65,
        // Match Saturn's dramatic wide-to-close zoom ratio on every planet, Sun, and Moon
        maxGestureZ: Math.max(baseZ, view.radius * (isMobile ? 12.5 : 11.0))
    };
}

function switchView(index) {
    currentViewIndex = (index + PLANET_VIEWS.length) % PLANET_VIEWS.length;
    const view = PLANET_VIEWS[currentViewIndex];

    if (view.isSolarSystem) {
        isSolarSystemView = true;
        clearDetailGroup();
        solarGroup.visible = true;
        detailGroup.visible = false;
        orbitLinesGroup.visible = orbitsVisible;
        solarPointLight.position.set(0, 0, 0);
        systemRoot.rotation.set(DEFAULT_SOLAR_TILT_X, 0, 0);
        camera.position.set(0, 0, DEFAULT_SOLAR_CAM_Z);
        bloomPass.strength = 0.36;
        bloomPass.threshold = 0.78;
        setTitleTheme('Solar System', '#ffbb55', 'Drag to rotate · Scroll to zoom · Double-click a planet');
    } else {
        isSolarSystemView = false;
        resetCameraState(true);
        solarGroup.visible = false;
        detailGroup.visible = true;
        systemRoot.rotation.set(0.14, 0, 0);
        camera.position.set(0, 0, getDetailBaseCamZ(view));
        bloomPass.strength = view.kind === 0 ? 0.56 : 0.32;
        bloomPass.threshold = view.kind === 0 ? 0.68 : 0.78;
        buildDetailView(view);
    }
    updateActiveNavPill(currentViewIndex);
}

// --- 9. HIT TESTING & PROJECTION ---
const _projVec = new THREE.Vector3();
function projectToScreen(x, y, z) {
    _projVec.set(x, y, z).applyMatrix4(systemRoot.matrixWorld).project(camera);
    return {
        x: (_projVec.x * 0.5 + 0.5) * window.innerWidth,
        y: (-_projVec.y * 0.5 + 0.5) * window.innerHeight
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
    const hitRadius = isMobile ? 38 : 34;

    for (let b = 0; b < BODIES.length; b++) {
        const c = getPlanetCenter(b);
        if (!c) continue;
        const s = projectToScreen(c.x, c.y, c.z);
        const dist = Math.hypot(s.x - screenX, s.y - screenY);
        const scaledRadius = hitRadius + BODIES[b].r * 2.2;
        if (dist < scaledRadius && dist < bestDist) {
            bestDist = dist;
            bestIdx = b;
        }
    }
    return bestIdx;
}

function returnFromDetailView() {
    const targetBodyIdx = currentViewIndex === 5 ? 3 : BODY_TO_PLANET_VIEW.indexOf(currentViewIndex);
    resetCameraState(false);
    focusTransition = 0;
    switchView(0);
    focusedPlanetIdx = targetBodyIdx >= 0 ? targetBodyIdx : -1;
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
            if (Math.hypot(x - touchDownX, y - touchDownY) > TAP_MOVE_THRESHOLD_PX) touchMoved = true;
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
            touchExpansion = Math.max(0, Math.min(2.2, touchExpansion + (distance - initialPinchDistance) * 0.012));
            gestureZoomActive = true;
            initialPinchDistance = distance;
        }
    }, { passive: false });

    renderer.domElement.addEventListener('touchend', (e) => {
        if (e.touches.length !== 0) return;
        if (touchMoved || wasMultiTouch) {
            touchMoved = false;
            wasMultiTouch = false;
            return;
        }
        const now = Date.now();
        if (now - lastTapTime > 350) {
            focusBeforeTap = focusedPlanetIdx;
            if (isSolarSystemView) {
                const clickedIdx = findClickedPlanet(touchDownX, touchDownY);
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
                const clickedIdx = findClickedPlanet(touchDownX, touchDownY);
                if (clickedIdx >= 0 && clickedIdx < BODY_TO_PLANET_VIEW.length) {
                    focusedPlanetIdx = -1;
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

    renderer.domElement.addEventListener('touchcancel', () => {
        touchMoved = false;
        wasMultiTouch = false;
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
    const { baseZ, minZ, maxGestureZ } = getZoomRange(PLANET_VIEWS[currentViewIndex]);
    if (gestureZoomActive) {
        // Carry over current pinch zoom distance so switching to wheel never jumps back to baseZ
        userZoomOffset = camera.position.z - baseZ;
        gestureZoomActive = false;
    }
    const minOffset = minZ - baseZ;
    const maxOffset = Math.max(500, maxGestureZ - baseZ);
    const zoomSpeed = Math.max(0.25, baseZ * 0.0009);
    userZoomOffset = Math.max(minOffset, Math.min(maxOffset, userZoomOffset + e.deltaY * zoomSpeed));
}, { passive: false });

renderer.domElement.addEventListener('click', (e) => {
    if (isMobile || !isSolarSystemView) return;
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
        if (isSolarSystemView) systemRoot.rotation.set(DEFAULT_SOLAR_TILT_X, 0, 0);
        showGestureIndicator('View Reset');
    } else if (e.key.toLowerCase() === 'o') {
        setOrbitsVisible(!orbitsVisible);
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

if (orbitsToggleBtn) {
    orbitsToggleBtn.addEventListener('click', () => setOrbitsVisible(!orbitsVisible));
}

resetBtn.addEventListener('click', () => {
    resetCameraState(true);
    if (isSolarSystemView) systemRoot.rotation.set(DEFAULT_SOLAR_TILT_X, 0, 0);
    showGestureIndicator('View Reset');
});

helpToggleBtn.addEventListener('click', () => {
    const isHidden = helpPanelEl.classList.toggle('hidden');
    helpToggleBtn.classList.toggle('active', !isHidden);
});

window.addEventListener('resize', () => {
    const pr = Math.min(window.devicePixelRatio, maxPixelRatio);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(pr);
    composer.setSize(window.innerWidth, window.innerHeight);
    if (starfield.material.uniforms.uPixelRatio) starfield.material.uniforms.uPixelRatio.value = pr;
    for (const dust of [beltRefs.mainDust, beltRefs.outerDust, beltRefs.innerDust]) {
        if (dust.material.uniforms.uPixelRatio) dust.material.uniforms.uPixelRatio.value = pr;
    }
});

// --- 12. MEDIAPIPE HAND TRACKING (STRICT ANTI-PHANTOM + ZERO ORBIT SHIFT) ---
let cameraEnabled = true;
let cameraUtils = null;
let hands = null;
let handTrackingInitialized = false;

function getPalmMetrics(landmarks) {
    const wrist = landmarks[0];
    const indexMcp = landmarks[5];
    const middleMcp = landmarks[9];
    const pinkyMcp = landmarks[17];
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
    if (overlayCtx && webcamOverlay) overlayCtx.clearRect(0, 0, webcamOverlay.width, webcamOverlay.height);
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
        const vw = videoElement.videoWidth || w;
        const vh = videoElement.videoHeight || h;
        const videoAspect = vw / vh;
        const boxAspect = w / h;
        let drawW = w, drawH = h, offX = 0, offY = 0;
        if (videoAspect > boxAspect) { drawW = h * videoAspect; offX = (w - drawW) * 0.5; }
        else if (videoAspect < boxAspect) { drawH = w / videoAspect; offY = (h - drawH) * 0.5; }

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
            overlayCtx.fillStyle = (isThumbs && p === 4) ? '#ffd166' : (isThumbs ? '#ffaa44' : '#7ef9c2');
            overlayCtx.beginPath();
            overlayCtx.arc(px(p), py(p), (isThumbs && p === 4) ? 3.4 : 1.8, 0, Math.PI * 2);
            overlayCtx.fill();
        }

        if (label) {
            const letter = label === 'Right' ? 'L' : (label === 'Left' ? 'R' : '?');
            overlayCtx.font = 'bold 11px sans-serif';
            overlayCtx.fillStyle = isThumbs ? '#ffd166' : '#ffffff';
            overlayCtx.fillText(letter, Math.max(4, Math.min(w - 14, px(0) - 4)), Math.max(12, Math.min(h - 4, py(0) - 6)));
        }
    }
}

function resetHandTrackingState() {
    lastHandPos = null;
    smoothedHandPos = null;
    activeHandLabel = null;
    prevNormPinch = null;
    thumbsUpDir = 0;
    thumbsUpStartTime = 0;
    thumbsUpFrames = 0;
    thumbsUpLastSeenTime = 0;
    thumbsUpArmed = true;
    clearWebcamOverlay();
}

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

    if (!(
        thumbExtension > 0.40 &&
        thumbRise > 0.30 &&
        thumbFromIndex > 0.48 &&
        thumbTip.y < thumbIP.y - 0.02 * palmSize &&
        thumbIP.y < thumbMCP.y &&
        thumbTip.y < highestKnuckleY
    )) return false;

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
        videoElement.srcObject.getTracks().forEach((t) => t.stop());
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
            try { cameraUtils.stop(); } catch (_) { /* ignore */ }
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
        if (webcamOverlay) webcamOverlay.classList.add('hidden');
        cameraToggleBtn.textContent = 'Camera: N/A';
        cameraToggleBtn.disabled = true;
        setCameraStatus('Hand tracking unavailable (offline)');
        return;
    }

    if (!handTrackingInitialized) {
        hands = new Hands({ locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}` });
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

            const rawL = results.multiHandLandmarks || [];
            const rawH = results.multiHandedness || [];
            const landmarksList = [];
            const handednessList = [];
            for (let i = 0; i < rawL.length; i++) {
                const lm = rawL[i];
                const h = rawH[i];
                if (!h || !h.label) continue;
                if ((typeof h.score === 'number' ? h.score : 1.0) < MIN_HAND_SCORE) continue;
                if (getPalmMetrics(lm).palmSize < MIN_PALM_SIZE) continue;
                landmarksList.push(lm);
                handednessList.push(h);
            }

            if (landmarksList.length === 0) {
                resetHandTrackingState();
                return;
            }

            const now = Date.now();
            let detectedThumbsDir = 0;
            let thumbsIdx = -1;
            for (let h = 0; h < landmarksList.length; h++) {
                if (isThumbsUp(landmarksList[h])) {
                    detectedThumbsDir = handednessList[h].label === 'Right' ? -1 : (handednessList[h].label === 'Left' ? 1 : 0);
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

            if (now - thumbsUpLastSeenTime >= THUMBS_UP_RELEASE_GRACE_MS) {
                thumbsUpDir = 0;
                thumbsUpStartTime = 0;
                thumbsUpFrames = 0;
                thumbsUpArmed = true;
            }

            let controlIdx = 0;
            if (activeHandLabel !== null) {
                const matchIdx = handednessList.findIndex((h) => h.label === activeHandLabel);
                if (matchIdx >= 0 && matchIdx < landmarksList.length) controlIdx = matchIdx;
                else { lastHandPos = null; smoothedHandPos = null; activeHandLabel = handednessList[0].label; }
            } else {
                activeHandLabel = handednessList[0].label;
            }

            const lm = landmarksList[controlIdx];
            const { palmSize, center } = getPalmMetrics(lm);

            // Pinch zoom (moves camera ONLY; pauses rotation only while thumb/index gap actively changes)
            const pinchDist = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y);
            const normPinch = pinchDist / palmSize;
            const pinchDelta = prevNormPinch === null ? 0 : Math.abs(normPinch - prevNormPinch);
            prevNormPinch = normPinch;
            const isActivelyPinching = pinchDelta > 0.05;
            const rawExp = Math.max(0, Math.min(2.2, (normPinch - 0.35) * 1.9));
            smoothedExpansion += (rawExp - smoothedExpansion) * (isMobile ? 0.36 : 0.42);
            expansionFactor = smoothedExpansion;

            if (isActivelyPinching) {
                gestureZoomActive = true;
                userZoomOffset = 0;
                lastHandPos = { x: center.x, y: center.y };
                smoothedHandPos = { x: center.x, y: center.y };
                handVelocity.x = 0;
                handVelocity.y = 0;
                return;
            }

            if (smoothedHandPos === null) smoothedHandPos = { x: center.x, y: center.y };
            else {
                smoothedHandPos.x += (center.x - smoothedHandPos.x) * handEmaAlpha;
                smoothedHandPos.y += (center.y - smoothedHandPos.y) * handEmaAlpha;
            }

            if (lastHandPos !== null) {
                const rawDx = smoothedHandPos.y - lastHandPos.y;
                const rawDy = -(smoothedHandPos.x - lastHandPos.x);
                if (Math.hypot(rawDx, rawDy) <= handMaxDelta) {
                    if (Math.abs(rawDx) > handDeadZone) {
                        const d = rawDx * handSensitivity;
                        handRotation.x += d;
                        const vx = handVelocity.x * 0.5 + d * 0.5;
                        handVelocity.x = Math.sign(vx) * Math.min(Math.abs(vx), handMaxVelocity);
                    } else handVelocity.x *= 0.78;
                    if (Math.abs(rawDy) > handDeadZone) {
                        const d = rawDy * handSensitivity;
                        handRotation.y += d;
                        const vy = handVelocity.y * 0.5 + d * 0.5;
                        handVelocity.y = Math.sign(vy) * Math.min(Math.abs(vy), handMaxVelocity);
                    } else handVelocity.y *= 0.78;
                }
            }
            lastHandPos = { x: smoothedHandPos.x, y: smoothedHandPos.y };
        });

        cameraUtils = new Camera(videoElement, {
            onFrame: async () => { if (cameraEnabled && hands) await hands.send({ image: videoElement }); },
            width: isMobile ? 320 : 640,
            height: isMobile ? 240 : 480,
            facingMode: 'user'
        });
        handTrackingInitialized = true;
    }

    const p = cameraUtils.start();
    if (p && typeof p.catch === 'function') {
        p.catch(() => {
            cameraEnabled = false;
            cameraToggleBtn.textContent = 'Camera: Off';
            cameraToggleBtn.classList.add('active');
            videoElement.classList.add('hidden');
            if (webcamOverlay) webcamOverlay.classList.add('hidden');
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
const clock = new THREE.Clock();
let prevTime = 0;
const _sunWorldPos = new THREE.Vector3();
const _saturnWorldPos = new THREE.Vector3();
const _focusWorldPos = new THREE.Vector3();

function animate() {
    requestAnimationFrame(animate);
    const time = clock.getElapsedTime();
    const dt = prevTime === 0 ? 1 / 60 : Math.min(time - prevTime, 0.05);
    prevTime = time;
    const dtScale = Math.min(dt * 60, 3);

    sharedShaderUniforms.uTime.value = time;

    if (lastHandPos === null && !isMouseDragging) {
        handRotation.x += handVelocity.x;
        handRotation.y += handVelocity.y;
        handVelocity.x *= 0.92;
        handVelocity.y *= 0.92;
    }

    const activeExpansion = Math.max(expansionFactor, touchExpansion);
    const isFocusActive = isSolarSystemView && focusedPlanetIdx >= 0 && focusTransition > FOCUS_ACTIVE_THRESHOLD;

    if (isSolarSystemView) {
        // Update planets & Sun
        for (let b = 0; b < BODIES.length; b++) {
            const body = BODIES[b];
            orbitAngles[b] += body.speed * 0.008 * dtScale;
            const a = orbitAngles[b];
            const ox = Math.cos(a) * body.orbitR;
            const oy = Math.sin(a) * body.orbitR * Math.sin(body.inc || 0);
            const oz = Math.sin(a) * body.orbitR;
            solarBodyGroups[b].position.set(ox, oy, oz);
            solarBodyMeshes[b].rotation.y += (b === 0 ? 0.0018 : (0.003 + b * 0.0005)) * dtScale;
        }

        // Update all 33 moons
        for (let i = 0; i < SOLAR_SYSTEM_MOONS.length; i++) {
            const m = SOLAR_SYSTEM_MOONS[i];
            moonOrbitAngles[i] += m.orbitSpeed * 0.16 * dtScale;
            const pPos = solarBodyGroups[m.parentIdx].position;
            const ma = moonOrbitAngles[i];
            solarMoonMeshes[i].position.set(
                pPos.x + Math.cos(ma) * m.orbitR,
                pPos.y,
                pPos.z + Math.sin(ma) * m.orbitR
            );
            solarMoonMeshes[i].rotation.y += m.spinSpeed * 0.05 * dtScale;
        }

        // Gentle belt rotation
        beltRefs.mainBelt.rotation.y += 0.00055 * dtScale;
        beltRefs.outerBelt.rotation.y += 0.00022 * dtScale;
        beltRefs.scatteredBelt.rotation.y += 0.00012 * dtScale;
        beltRefs.mainDust.rotation.y += 0.00045 * dtScale;
        beltRefs.outerDust.rotation.y += 0.00018 * dtScale;
        beltRefs.innerDust.rotation.y += 0.0008 * dtScale;

        // Update rotation BEFORE matrix sync so shadows & hit-testing have zero lag during gestures
        const baseTiltX = DEFAULT_SOLAR_TILT_X;
        if (!isFocusActive) ambientSpinY += dt * 0.025;
        systemRoot.rotation.x += ((handRotation.x + baseTiltX) - systemRoot.rotation.x) * 0.18;
        systemRoot.rotation.y += ((handRotation.y + ambientSpinY) - systemRoot.rotation.y) * 0.18;

        // Keep Sun & Saturn world positions synced for accurate planet crescents & ring shadows
        systemRoot.updateMatrixWorld();
        solarBodyGroups[0].getWorldPosition(_sunWorldPos);
        sharedShaderUniforms.uSunWorldPos.value.copy(_sunWorldPos);
        solarPointLight.position.copy(_sunWorldPos);

        if (solarSaturnRingMat) {
            solarBodyGroups[6].getWorldPosition(_saturnWorldPos);
            solarSaturnRingMat.uniforms.uPlanetCenter.value.copy(_saturnWorldPos);
        }
    } else {
        // Detail View: rotate smoothly before updating shadow matrix
        ambientSpinY += dt * 0.06;
        systemRoot.rotation.x += ((handRotation.x + 0.14) - systemRoot.rotation.x) * 0.18;
        systemRoot.rotation.y += ((handRotation.y + ambientSpinY) - systemRoot.rotation.y) * 0.18;
        systemRoot.updateMatrixWorld();

        // Detail View: crisp directional sunlight for crescent shading
        sharedShaderUniforms.uSunWorldPos.value.copy(detailSunPos);
        solarPointLight.position.copy(detailSunPos);

        if (detailPlanetMesh) {
            detailPlanetMesh.rotation.y += 0.003 * dtScale;
        }
        if (detailSaturnRingMat && detailPlanetMesh) {
            detailPlanetMesh.getWorldPosition(_saturnWorldPos);
            detailSaturnRingMat.uniforms.uPlanetCenter.value.copy(_saturnWorldPos);
        }
        for (let i = 0; i < currentDetailMoons.length; i++) {
            const m = currentDetailMoons[i];
            detailMoonAngles[i] += m.speed * 0.008 * dtScale;
            const a = detailMoonAngles[i];
            detailMoonMeshes[i].position.set(Math.cos(a) * m.orbitR, 0, Math.sin(a) * m.orbitR);
            detailMoonMeshes[i].rotation.y += 0.006 * dtScale;
        }
    }

    // Camera positioning (identical Saturn-style logarithmic gesture zoom across ALL planets)
    const view = PLANET_VIEWS[currentViewIndex];
    const { baseZ: baseCamZ, minZ: minCamZ, maxGestureZ } = getZoomRange(view);

    if (isSolarSystemView && focusedPlanetIdx >= 0) {
        focusTransition = Math.min(1, focusTransition + FOCUS_TRANSITION_SPEED);
        const c = getPlanetCenter(focusedPlanetIdx);
        if (c) {
            _focusWorldPos.set(c.x, c.y, c.z).applyMatrix4(systemRoot.matrixWorld);
            const planetR = BODIES[focusedPlanetIdx].r;
            const focusDist = FOCUS_CAM_DISTANCE + planetR * 3.0;
            const handFocusZoom = Math.min(activeExpansion * 35, 95);
            const rawTargetCamZ = baseCamZ * (1 - focusTransition) + (_focusWorldPos.z + focusDist - handFocusZoom) * focusTransition + userZoomOffset;
            const targetCamZ = Math.max(_focusWorldPos.z + planetR * 2.2 + 8, rawTargetCamZ);

            camera.position.z += (targetCamZ - camera.position.z) * 0.1;
            camera.position.x += (_focusWorldPos.x * focusTransition - camera.position.x) * 0.08;
            camera.position.y += (_focusWorldPos.y * focusTransition - camera.position.y) * 0.08;

            const fb = BODIES[focusedPlanetIdx];
            setTitleTheme(fb.name, fb.accent, 'Focused · Double-click for detail view · Esc to zoom out');
        }
    } else {
        focusTransition = focusTransition > 0.001 ? Math.max(0, focusTransition - FOCUS_TRANSITION_SPEED) : 0;
        let targetCamZ;
        if (gestureZoomActive) {
            const zoomNorm = Math.min(activeExpansion / 2.2, 1.0);
            targetCamZ = Math.max(minCamZ, maxGestureZ * Math.pow(minCamZ / maxGestureZ, zoomNorm));
        } else {
            targetCamZ = Math.max(minCamZ, baseCamZ + userZoomOffset);
        }
        camera.position.z += (targetCamZ - camera.position.z) * 0.20;
        camera.position.x += (0 - camera.position.x) * 0.12;
        camera.position.y += (0 - camera.position.y) * 0.12;
        if (isSolarSystemView && focusTransition < FOCUS_ACTIVE_THRESHOLD) {
            setTitleTheme('Solar System', '#ffbb55', 'Drag to rotate · Scroll to zoom · Double-click a planet');
        }
    }

    composer.render();
}

animate();
