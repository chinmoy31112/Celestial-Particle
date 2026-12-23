// --- 1. THREE.JS SCENE & POST-PROCESSING SETUP ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020308);

const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
const maxPixelRatio = isMobile ? 1.5 : 2;

const DEFAULT_SOLAR_CAM_Z = 660;
const DEFAULT_SOLAR_TILT_X = 0.38; // Elevated 3/4 view looking across the sunlit plane
const FOCUS_CAM_DISTANCE = 32;
const SATURN_RING_TILT = 26.7 * Math.PI / 180;
const URANUS_AXIAL_TILT = 1.706; // ~97.8 deg

// Milky Way barred spiral constants (true deep-space gap between Solar System & galaxy)
const GALAXY_RADIUS = 14500;
const GALAXY_SCALE = GALAXY_RADIUS / 3800; // preserves exact galaxy proportions & beacon appearance
const GALAXY_BAR_ANGLE = 0.22; // matches slight tilt of the galactic bar
const GALAXY_DEFAULT_TILT_X = 1.38; // near face-on cinematic view
const GALAXY_CAM_DEFAULT_Z = 30000;
const GALAXY_CAM_MAX_Z = 56000;
const SOLAR_TO_GALAXY_START_Z = 4600;
const SOLAR_TO_GALAXY_END_Z = 14500;
const SOLAR_MAX_ZOOM_Z = GALAXY_CAM_MAX_Z;
const GALAXY_TO_SOLAR_HANDOFF_Z = 17000;
// Real Milky Way Sun position: ~26,670 ly from Sagittarius A* (~53% of visible disk radius)
// inside the Orion Spur between the inner Sagittarius arm and outer Perseus arm, ~65 ly north of midplane.
const GALAXY_SUN_POS = new THREE.Vector3(Math.round(1375 * GALAXY_SCALE), Math.round(16 * GALAXY_SCALE), Math.round(-1375 * GALAXY_SCALE));

const SOLAR_VIEW_IDX = 1;
const MOON_VIEW_IDX = 6;

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.4, 120000);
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
const cameraStatusEl = document.getElementById('camera-status');
const cameraToggleBtn = document.getElementById('camera-toggle');
const orbitsToggleBtn = document.getElementById('orbits-toggle');
const helixToggleBtn = document.getElementById('helix-toggle');
const helpToggleBtn = document.getElementById('help-toggle');
const helpPanelEl = document.getElementById('help-panel');
const videoElement = document.getElementById('webcam');
const webcamOverlay = document.getElementById('webcam-overlay');
const overlayCtx = webcamOverlay ? webcamOverlay.getContext('2d') : null;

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

const BODY_TO_PLANET_VIEW = [2, 3, 4, 5, 7, 8, 9, 10, 11];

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
    { parentIdx: 6, orbitR: 52.0, r: 0.85, orbitSpeed: 0.015, spinSpeed: 0.02, color: 0x5c524a },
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
    { name: 'Milky Way', isMilkyWay: true, accent: '#e8d4b0' },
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
                float rim = pow(max(1.0 - ndotv, 0.0001), 2.4);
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

                // Real Sun-direction day/night crescent lighting (preserves dark night side with faint surface detail)
                vec3 N = normalize(vWorldNormal);
                vec3 L = normalize(uSunWorldPos - vWorldPos);
                vec3 V = normalize(cameraPosition - vWorldPos);
                float ndotl = dot(N, L);
                float diffuse = smoothstep(-0.22, 0.88, ndotl);
                float nightAmbient = 0.14;

                // Subtle warm sunlight tint on the lit hemisphere, cool starlight bounce on night side
                vec3 sunTint = vec3(1.06, 0.99, 0.90);
                vec3 lit = col * (sunTint * diffuse * 1.12 + vec3(0.42, 0.45, 0.54) * nightAmbient);

                // Ocean specular glint on Earth
                if (specMask > 0.01 && ndotl > 0.0) {
                    vec3 H = normalize(L + V);
                    float spec = pow(max(dot(N, H), 0.0001), 42.0) * specMask * diffuse;
                    lit += vec3(0.95, 0.92, 0.82) * spec * 0.6;
                }

                // Sunlit atmospheric Fresnel rim glow
                if (uAtmoStrength > 0.01) {
                    float rim = pow(max(1.0 - max(dot(N, V), 0.0), 0.0001), 2.6);
                    float sunSide = smoothstep(-0.35, 0.65, ndotl);
                    lit += uAtmoColor * rim * uAtmoStrength * (0.28 + 0.92 * sunSide);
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
                // BackSide sphere (r = 1.14 * planetR): visible halo band spans dot(N, V) in [-0.48, 0.0],
                // peaking right at the planet's limb (-0.48) and feathering to 0 at the outer edge (0.0).
                float fresnel = pow(clamp(-dot(N, V) / 0.50, 0.0001, 1.0), 2.4);
                float sunSide = smoothstep(-0.35, 0.65, dot(-N, L));
                float alpha = fresnel * uStrength * (0.24 + 0.76 * sunSide);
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
    [0.00, 'rgba(255, 220, 140, 0.44)'],
    [0.14, 'rgba(255, 162, 68, 0.24)'],
    [0.36, 'rgba(176, 98, 32, 0.11)'],
    [0.64, 'rgba(88, 46, 15, 0.04)'],
    [1.00, 'rgba(0, 0, 0, 0)']
]);

const innerCoronaTex = createGlowTexture([
    [0.00, 'rgba(255, 250, 220, 0.88)'],
    [0.24, 'rgba(255, 198, 92, 0.54)'],
    [0.52, 'rgba(255, 126, 30, 0.18)'],
    [1.00, 'rgba(0, 0, 0, 0)']
]);

let solarInnerCoronaMat = null;
let solarOuterCoronaMat = null;

function addSolarCorona(parent, sunRadius, isSolarSystem = false) {
    const innerMat = new THREE.SpriteMaterial({
        map: innerCoronaTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
    });
    const inner = new THREE.Sprite(innerMat);
    inner.scale.set(sunRadius * 4.2, sunRadius * 4.2, 1);
    parent.add(inner);

    const outerMat = new THREE.SpriteMaterial({
        map: outerCoronaTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
    });
    const outer = new THREE.Sprite(outerMat);
    outer.scale.set(sunRadius * 15.0, sunRadius * 15.0, 1);
    parent.add(outer);

    if (isSolarSystem) {
        solarInnerCoronaMat = innerMat;
        solarOuterCoronaMat = outerMat;
    }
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
    // Real 60.2° galactic inclination so Milky Way band stars sit inside the sky dome's dust band
    const bandTilt = 60.2 * Math.PI / 180;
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
            uPixelRatio: { value: Math.min(window.devicePixelRatio, maxPixelRatio) },
            uOpacity: { value: 1.0 },
            uDrift: { value: 0.0 },
            uDriftMix: { value: 0.0 },
            uWrapHalf: { value: 9200.0 },
            uTravelDir: { value: new THREE.Vector3(-0.14, 0.8678, 0.4768).normalize() }
        },
        vertexShader: `
            attribute float size;
            attribute float aPhase;
            uniform float uTime;
            uniform float uPixelRatio;
            uniform float uDrift;
            uniform float uDriftMix;
            uniform float uWrapHalf;
            uniform vec3 uTravelDir;
            varying vec3 vColor;
            varying float vEdgeFade;
            void main() {
                float tw = 0.78 + 0.22 * sin(uTime * 1.6 + aPhase);
                vColor = color * tw;

                vec3 p = position;
                float edgeFade = 1.0;
                if (uDriftMix > 0.001) {
                    // Real 3D parallax: brighter/closer stars glide noticeably faster than distant ones
                    float parallax = clamp(0.45 + size * 0.32, 0.45, 2.2);
                    float d = dot(p, uTravelDir);
                    float wrapped = mod(d - uDrift * parallax + uWrapHalf, 2.0 * uWrapHalf) - uWrapHalf;
                    p += uTravelDir * (wrapped - d) * uDriftMix;
                    edgeFade = mix(1.0, smoothstep(uWrapHalf, uWrapHalf * 0.72, abs(wrapped)), uDriftMix);
                }
                vEdgeFade = edgeFade;

                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                gl_PointSize = clamp(size * uPixelRatio, 1.0, 7.0);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: `
            uniform float uOpacity;
            varying vec3 vColor;
            varying float vEdgeFade;
            void main() {
                float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
                if (r > 1.0) discard;
                float a = exp(-r * r * 5.0) * uOpacity * vEdgeFade;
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

// --- 5B. PHOTOREALISTIC BARRED SPIRAL MILKY WAY (BEER-LAMBERT DUST + 3D CLUSTERS) ---
function createSunBeaconTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    // Rich warm golden-white outer halo + blazing pinpoint core
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    g.addColorStop(0.10, 'rgba(255, 246, 204, 0.98)');
    g.addColorStop(0.24, 'rgba(255, 204, 96, 0.62)');
    g.addColorStop(0.50, 'rgba(244, 166, 56, 0.16)');
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    // Subtle 4-point telescopic diffraction spikes so our Sun unmistakably stands out
    ctx.save();
    ctx.translate(c, c);
    for (let i = 0; i < 2; i++) {
        ctx.save();
        ctx.rotate(i * Math.PI * 0.5);
        const sg = ctx.createLinearGradient(-c * 0.88, 0, c * 0.88, 0);
        sg.addColorStop(0.0, 'rgba(255, 224, 140, 0.0)');
        sg.addColorStop(0.38, 'rgba(255, 232, 165, 0.36)');
        sg.addColorStop(0.50, 'rgba(255, 255, 245, 0.92)');
        sg.addColorStop(0.62, 'rgba(255, 232, 165, 0.36)');
        sg.addColorStop(1.0, 'rgba(255, 224, 140, 0.0)');
        ctx.fillStyle = sg;
        ctx.fillRect(-c * 0.88, -2.5, c * 1.76, 5);
        ctx.restore();
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
}

function createSunPulseRingTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.shadowColor = 'rgba(255, 204, 88, 0.95)';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = 'rgba(255, 218, 118, 0.95)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.68, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
}

function createPhotorealMilkyWayTexture(size) {
    // Deterministic PRNG so the galaxy always renders identically iconic
    let seed = 0x51a7c93b;
    const rand = () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    // Fast periodic 256x256 value noise LUT for blazing-fast multi-octave FBM
    const LUT_MASK = 255;
    const lut = new Float32Array(256 * 256);
    for (let i = 0; i < lut.length; i++) lut[i] = rand();

    const vnoise = (x, y) => {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const xf = x - xi;
        const yf = y - yi;
        const u = xf * xf * (3 - 2 * xf);
        const v = yf * yf * (3 - 2 * yf);
        const x0 = xi & LUT_MASK;
        const y0 = yi & LUT_MASK;
        const x1 = (x0 + 1) & LUT_MASK;
        const y1 = (y0 + 1) & LUT_MASK;
        const a = lut[(y0 << 8) | x0];
        const b = lut[(y0 << 8) | x1];
        const c = lut[(y1 << 8) | x0];
        const d = lut[(y1 << 8) | x1];
        return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
    };

    const fbm = (x, y, octaves) => {
        let sum = 0;
        let amp = 0.5;
        let norm = 0;
        for (let o = 0; o < octaves; o++) {
            sum += amp * vnoise(x, y);
            norm += amp;
            const nx = x * 2.03 - y * 0.41 + 13.7;
            const ny = x * 0.41 + y * 2.03 + 29.1;
            x = nx; y = ny;
            amp *= 0.5;
        }
        return sum / norm;
    };

    const ridged = (x, y, octaves) => {
        let sum = 0;
        let amp = 0.55;
        let norm = 0;
        for (let o = 0; o < octaves; o++) {
            const n = 1.0 - Math.abs(vnoise(x, y) * 2.0 - 1.0);
            sum += amp * n * n;
            norm += amp;
            const nx = x * 2.07 + y * 0.35 + 7.3;
            const ny = -x * 0.35 + y * 2.07 + 19.4;
            x = nx; y = ny;
            amp *= 0.52;
        }
        return sum / norm;
    };

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;

    // Low-res brightness map used to rejection-sample 3D stars onto exact arm crests
    const gridN = 128;
    const armGrid = new Float32Array(gridN * gridN);

    const cosB = Math.cos(GALAXY_BAR_ANGLE);
    const sinB = Math.sin(GALAXY_BAR_ANGLE);
    const pitch = 2.72;
    const oct = size >= 640 ? 3 : 3;

    for (let py = 0; py < size; py++) {
        // Flip Y so canvas top matches world -Z (aligned with PlaneGeometry rotated -PI/2 on X)
        const ny = (py / (size - 1)) * 2.0 - 1.0;
        const gy = Math.min(gridN - 1, Math.floor((py / size) * gridN));
        for (let px = 0; px < size; px++) {
            const nx = (px / (size - 1)) * 2.0 - 1.0;
            const r2 = nx * nx + ny * ny;
            if (r2 >= 0.99) continue;

            const r = Math.sqrt(r2);
            const edgeFade = Math.max(0, Math.min(1, (0.97 - r) / 0.32));
            const edge = edgeFade * edgeFade * (3 - 2 * edgeFade);

            // Rotate into elongated barred-core coordinates
            const bx = nx * cosB - ny * sinB;
            const by = nx * sinB + ny * cosB;

            // Smooth organic domain warping (keeps majestic logarithmic spiral flow, zero contour rings)
            const wx1 = fbm(nx * 2.5 + 1.3, ny * 2.5 + 4.7, 2) - 0.5;
            const wy1 = fbm(nx * 2.5 + 8.1, ny * 2.5 + 2.2, 2) - 0.5;
            const wx2 = fbm(nx * 6.2 + 3.9, ny * 6.2 + 9.2, 2) - 0.5;
            const wy2 = fbm(nx * 6.2 + 6.7, ny * 6.2 + 5.4, 2) - 0.5;
            const wnx = nx + wx1 * 0.125 + wx2 * 0.048;
            const wny = ny + wy1 * 0.125 + wy2 * 0.048;

            const wr = Math.max(0.05, Math.hypot(wnx, wny));
            const wTheta = Math.atan2(wny, wnx) + GALAXY_BAR_ANGLE;
            const logR = Math.log(wr);
            const streamU = wTheta - pitch * logR;

            // Distinct luminous elongated central bar + subtle bright ansae tips + compact bulge
            const bar = Math.exp(-(bx * bx * 124.0 + by * by * 11.4));
            const barHalo = Math.exp(-(bx * bx * 32.0 + by * by * 5.6)) * 0.36;
            const ansa1 = Math.exp(-(bx * bx * 105.0 + (by - 0.19) * (by - 0.19) * 56.0)) * 0.36;
            const ansa2 = Math.exp(-(bx * bx * 105.0 + (by + 0.19) * (by + 0.19) * 56.0)) * 0.36;
            const bulge = Math.exp(-r2 * 54.0) * 0.65;
            const innerDisk = Math.exp(-r2 * 8.6) * 0.32;

            // Sweeping 2-arm primary + 2-arm secondary + trailing spurs
            const pMain = 2.0 * streamU + 0.58;
            const cMain = Math.max(0, 0.5 + 0.5 * Math.cos(pMain));
            const armMain = Math.pow(cMain, 2.35);
            const armMainWide = Math.pow(cMain, 1.25);

            const pSub = 2.0 * (streamU + 1.57) - 0.42;
            const armSub = Math.pow(Math.max(0, 0.5 + 0.5 * Math.cos(pSub)), 2.8) * 0.72;

            const spurPhase = 4.0 * (wTheta - 3.35 * logR) + 1.0;
            const spur = Math.pow(Math.max(0, 0.5 + 0.5 * Math.cos(spurPhase)), 3.2) * 0.42;

            // Pure Cartesian billowing star clouds (fast & photographic)
            const cloudLarge = fbm(wnx * 4.9 + 3.7, wny * 4.9 + 7.1, oct);
            const cloudMid = fbm(wnx * 11.8 + 9.4, wny * 11.8 + 2.3, 2);
            const cloudFine = vnoise(nx * 26.0 + 4.1, ny * 26.0 + 7.6);

            const envIn = Math.max(0, Math.min(1, (r - 0.10) / 0.145));
            const envOut = Math.max(0, Math.min(1, (0.95 - r) / 0.36));
            const armEnv = envIn * envIn * (3 - 2 * envIn) * envOut * envOut * (3 - 2 * envOut);

            // Luminous frothy arm clouds separated by crisp dark inter-arm lanes
            const cloudMix = cloudLarge * 0.50 + cloudMid * 0.34 + cloudFine * 0.16;
            const clump = 0.38 + 1.32 * Math.pow(Math.max(0, (cloudMix - 0.14) / 0.80), 1.30);
            const armLight = (armMain * 1.12 + armSub + spur * (0.42 + 0.58 * cloudMid)) * armEnv * clump;
            const diffuseArm = (armMainWide * 0.38 + armSub * 0.24) * armEnv * (0.38 + 0.62 * cloudLarge);

            // Soft organic dark sepia-charcoal dust lanes hugging inner edges of the arms & bar
            const dBand = Math.pow(Math.max(0, 0.5 + 0.5 * Math.cos(pMain + 0.78)), 2.6);
            const dBandSub = Math.pow(Math.max(0, 0.5 + 0.5 * Math.cos(pSub + 0.72)), 3.0) * 0.56;
            const dCloud = fbm(wnx * 8.6 - 4.2, wny * 8.6 + 3.1, oct);
            const dFine = ridged(wnx * 13.5 + 1.9, wny * 13.5 + 6.4, 2);
            const dEnv = Math.max(0, Math.min(1, (r - 0.065) / 0.12)) * Math.max(0, Math.min(1, (0.90 - r) / 0.32));

            const barSideDust = Math.exp(-Math.pow((Math.abs(bx) - 0.105) / 0.078, 2.0)) * Math.exp(-(by * by * 8.5)) * dCloud * 0.64;
            const dustTau = (dBand * 1.75 + dBandSub + 0.24) * Math.max(0, (dCloud - 0.26) * 1.55) * (0.50 + 0.62 * dFine) * dEnv + barSideDust;
            const transmittance = Math.exp(-dustTau * 1.38);

            // Delicate realistic rose/magenta H-II pockets tucked tightly inside outer bright arms
            const h2Noise = fbm(wnx * 21.0 + 14.2, wny * 21.0 + 5.3, 2);
            const h2Knot = Math.max(0, (h2Noise - 0.63) / 0.28);
            const h2Mask = h2Knot * h2Knot * Math.min(1.0, (armMain + armSub * 0.60) * 1.8) * armEnv;

            // Real Milky Way palette: warm golden-amber bar -> dusty bronze -> deep slate/sapphire-blue arms
            const rCore = bar * 0.92 + ansa1 * 0.72 + ansa2 * 0.72 + bulge * 0.78 + barHalo * 0.55;
            const outerMix = Math.max(0, Math.min(1, (r - 0.14) / 0.36));
            const ridgeWhiteness = Math.max(0, Math.min(1, armLight * 0.55));

            let lr = 0.74 + (0.28 - 0.74) * outerMix;
            let lg = 0.54 + (0.37 - 0.54) * outerMix;
            let lb = 0.36 + (0.64 - 0.36) * outerMix;

            lr += (0.62 - lr) * ridgeWhiteness * 0.45;
            lg += (0.72 - lg) * ridgeWhiteness * 0.45;
            lb += (0.94 - lb) * ridgeWhiteness * 0.45;

            // Headroom-safe disk luminance so additive 3D star clusters never blow out to white
            const diskLum = Math.pow(Math.max(0, armLight * 0.74 + diffuseArm * 0.45 + innerDisk * 0.52), 1.18);
            let cr = lr * diskLum * 1.38;
            let cg = lg * diskLum * 1.38;
            let cb = lb * diskLum * 1.38;

            // Delicate dusty-rose/magenta H-II star-forming knots
            cr += h2Mask * 0.96;
            cg += h2Mask * 0.30;
            cb += h2Mask * 0.48;

            // Beer-Lambert dark espresso/mahogany dust extinction
            const scatterDust = (1.0 - transmittance) * Math.min(1.0, diskLum * 0.85 + rCore * 0.30);
            cr = cr * transmittance + scatterDust * 0.16;
            cg = cg * transmittance + scatterDust * 0.092;
            cb = cb * transmittance + scatterDust * 0.072;

            // Rich warm golden-cream barred core (never clipped chalk-white!)
            const barTrans = 0.66 + 0.34 * transmittance;
            cr += rCore * 1.24 * barTrans;
            cg += rCore * 1.00 * barTrans;
            cb += rCore * 0.72 * barTrans;

            // Controlled filmic rolloff leaving generous headroom for additive stars & bloom
            cr = (1.0 - Math.exp(-cr * 1.48)) * edge;
            cg = (1.0 - Math.exp(-cg * 1.48)) * edge;
            cb = (1.0 - Math.exp(-cb * 1.48)) * edge;

            const lumMax = Math.max(cr, cg, cb);
            const alpha = Math.min(1.0, Math.max(lumMax * 1.65, (1.0 - transmittance) * armEnv * 0.80) * edge);

            const idx = (py * size + px) * 4;
            data[idx] = Math.min(255, Math.round(cr * 255));
            data[idx + 1] = Math.min(255, Math.round(cg * 255));
            data[idx + 2] = Math.min(255, Math.round(cb * 255));
            data[idx + 3] = Math.min(255, Math.round(alpha * 255));

            const gx = Math.min(gridN - 1, Math.floor((px / size) * gridN));
            const gi = gy * gridN + gx;
            const starWeight = Math.min(1.0, (armLight * 1.18 + rCore * 0.88) * (0.25 + 0.75 * transmittance) * edge);
            if (starWeight > armGrid[gi]) armGrid[gi] = starWeight;
        }
    }

    ctx.putImageData(img, 0, 0);

    // Overlay crisp micro star-clouds, pinpoint OB blue beads & tiny ruby H-II knots
    ctx.globalCompositeOperation = 'lighter';
    const knotCount = size >= 480 ? 3200 : 1800;
    let placed = 0;
    let guard = 0;
    while (placed < knotCount && guard < knotCount * 10) {
        guard++;
        const ux = rand();
        const uy = rand();
        const gx = Math.min(gridN - 1, Math.floor(ux * gridN));
        const gy = Math.min(gridN - 1, Math.floor(uy * gridN));
        const w = armGrid[gy * gridN + gx];
        if (rand() > w * w * 1.55) continue;

        const cx = ux * size;
        const cy = uy * size;
        const rNorm = Math.hypot(ux * 2 - 1, uy * 2 - 1);
        const roll = rand();
        if (roll < 0.032 && rNorm > 0.22 && rNorm < 0.85) {
            // Tiny crisp dusty-rose H-II emission knot
            const rad = 1.6 + rand() * 2.8;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
            g.addColorStop(0, 'rgba(220, 92, 128, 0.44)');
            g.addColorStop(0.5, 'rgba(165, 52, 82, 0.16)');
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
        } else if (roll < 0.085) {
            // Subtle soft colored star-cloud tint (no white haze blowout)
            const rad = 2.0 + rand() * 3.4;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
            if (rNorm < 0.22) {
                g.addColorStop(0, 'rgba(238, 188, 122, 0.14)');
                g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            } else {
                g.addColorStop(0, 'rgba(128, 168, 238, 0.12)');
                g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            }
            ctx.fillStyle = g;
            ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
        } else {
            // Delicate pinpoint star speck
            const sz = 0.5 + rand() * 0.85;
            if (rNorm < 0.24) {
                ctx.fillStyle = `rgba(248, 206, 146, ${(0.16 + rand() * 0.26).toFixed(2)})`;
            } else {
                ctx.fillStyle = `rgba(164, 198, 248, ${(0.14 + rand() * 0.28).toFixed(2)})`;
            }
            ctx.fillRect(cx, cy, sz, sz);
        }
        placed++;
    }
    ctx.globalCompositeOperation = 'source-over';

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return { tex, armGrid, gridN };
}

function buildMilkyWayGalaxy() {
    const group = new THREE.Group();
    group.visible = false;

    const galaxyUniforms = {
        uTime: sharedShaderUniforms.uTime,
        uOpacity: { value: 0.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio, maxPixelRatio) }
    };

    // 1. Pre-baked high-detail Beer-Lambert Milky Way disk (fast load + 60fps even on budget mobile)
    const diskSize = isMobile ? 384 : 512;
    const { tex: galaxyTex, armGrid, gridN } = createPhotorealMilkyWayTexture(diskSize);
    const diskSpan = GALAXY_RADIUS * 2.25;
    const diskGeo = new THREE.PlaneGeometry(diskSpan, diskSpan, 1, 1);
    diskGeo.rotateX(-Math.PI / 2);

    const diskMat = new THREE.MeshBasicMaterial({
        map: galaxyTex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        opacity: 0.0
    });

    const diskMesh = new THREE.Mesh(diskGeo, diskMat);
    group.add(diskMesh);

    // 2. Subtle warm golden core glow (never washes out the elongated bar or dust lanes)
    const coreGlowTex = createGlowTexture([
        [0.0, 'rgba(255, 222, 168, 0.65)'],
        [0.26, 'rgba(222, 168, 102, 0.28)'],
        [0.58, 'rgba(138, 98, 66, 0.08)'],
        [1.0, 'rgba(0, 0, 0, 0.0)']
    ]);
    const coreGlowMat = new THREE.SpriteMaterial({
        map: coreGlowTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0.0
    });
    const coreGlow = new THREE.Sprite(coreGlowMat);
    coreGlow.scale.set(GALAXY_RADIUS * 0.42, GALAXY_RADIUS * 0.56, 1);
    coreGlow.position.set(0, 14 * GALAXY_SCALE, 0);
    group.add(coreGlow);

    // 3. 3D sparkling star clusters rejection-sampled directly onto the bright spiral arms
    const starCount = isMobile ? 9000 : 20000;
    const sGeo = new THREE.BufferGeometry();
    const sPos = new Float32Array(starCount * 3);
    const sCol = new Float32Array(starCount * 3);
    const sSiz = new Float32Array(starCount);
    const sPha = new Float32Array(starCount);

    let seed = 0x2c4e8a91;
    const rand = () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const halfSpan = diskSpan * 0.5;
    let placed = 0;
    let guard = 0;
    while (placed < starCount && guard < starCount * 16) {
        guard++;
        const isHalo = placed >= starCount * 0.94;
        let ux, uy, w;
        if (isHalo) {
            ux = rand();
            uy = rand();
            w = 1;
        } else {
            ux = rand();
            uy = rand();
            const gx = Math.min(gridN - 1, Math.floor(ux * gridN));
            const gy = Math.min(gridN - 1, Math.floor(uy * gridN));
            w = armGrid[gy * gridN + gx];
            if (rand() > w * w * 1.45) continue;
        }

        const x = (ux * 2.0 - 1.0) * halfSpan;
        const z = (uy * 2.0 - 1.0) * halfSpan;
        const rNorm = Math.hypot(ux * 2.0 - 1.0, uy * 2.0 - 1.0);
        const y = (isHalo
            ? (rand() - 0.5) * 340
            : (rand() + rand() - 1.0) * (rNorm < 0.22 ? (160 - rNorm * 300) : (52 * (1 - rNorm * 0.5)))) * GALAXY_SCALE;

        const i3 = placed * 3;
        let cr = 0.86, cg = 0.90, cb = 1.0;
        let size = 1.2 + rand() * 1.5;
        let br = 0.35 + rand() * 0.52;

        if (isHalo) {
            cr = 0.72; cg = 0.80; cb = 0.96;
            br = 0.11 + rand() * 0.16;
            size = 0.85 + rand() * 1.1;
        } else if (rNorm < 0.24) {
            // Warm amber-gold galactic bar stars (calibrated so 20k additive points never clip white)
            cr = 1.0; cg = 0.78 + rand() * 0.10; cb = 0.46 + rand() * 0.14;
            br = 0.13 + rand() * 0.20;
            size = 1.0 + rand() * 1.6;
        } else {
            const cRoll = rand();
            if (cRoll < 0.048 && rNorm < 0.84) {
                // Delicate dusty-rose H-II star-forming knot
                cr = 0.94; cg = 0.30; cb = 0.46;
                size = 2.0 + rand() * 2.2;
                br = 0.25 + rand() * 0.24;
            } else if (cRoll < 0.72) {
                // Deep sapphire / sky-blue OB young spiral stars
                cr = 0.44 + rand() * 0.22; cg = 0.64 + rand() * 0.18; cb = 1.0;
                br = 0.13 + rand() * 0.21;
                if (rand() > 0.985) { size = 2.2 + rand() * 1.4; br = 0.56; }
            } else {
                // Warm antique-gold older disk stars
                cr = 0.96; cg = 0.74 + rand() * 0.12; cb = 0.48 + rand() * 0.14;
                br = 0.10 + rand() * 0.16;
            }
        }

        sPos[i3] = x; sPos[i3 + 1] = y; sPos[i3 + 2] = z;
        sCol[i3] = cr * br; sCol[i3 + 1] = cg * br; sCol[i3 + 2] = cb * br;
        sSiz[placed] = size;
        sPha[placed] = rand() * Math.PI * 20;
        placed++;
    }

    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    sGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
    sGeo.setAttribute('size', new THREE.BufferAttribute(sSiz, 1));
    sGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPha, 1));

    const galaxyStarMat = new THREE.ShaderMaterial({
        uniforms: {
            uTime: galaxyUniforms.uTime,
            uPixelRatio: galaxyUniforms.uPixelRatio,
            uOpacity: galaxyUniforms.uOpacity
        },
        vertexShader: `
            attribute float size;
            attribute float aPhase;
            uniform float uTime;
            uniform float uPixelRatio;
            varying vec3 vColor;
            void main() {
                float tw = 0.84 + 0.16 * sin(uTime * 1.4 + aPhase);
                vColor = color * tw;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_PointSize = clamp(size * uPixelRatio, 1.0, 6.2);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: `
            uniform float uOpacity;
            varying vec3 vColor;
            void main() {
                float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
                if (r > 1.0) discard;
                float a = exp(-r * r * 5.2) * uOpacity;
                gl_FragColor = vec4(vColor, a);
            }
        `,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });

    const galaxyStars = new THREE.Points(sGeo, galaxyStarMat);
    group.add(galaxyStars);

    // 4. Tiny distant companion dwarf galaxy (subtle smudge on far right outer edge)
    const dwarfTex = createGlowTexture([
        [0.0, 'rgba(232, 234, 245, 0.72)'],
        [0.35, 'rgba(176, 184, 212, 0.25)'],
        [1.0, 'rgba(0, 0, 0, 0.0)']
    ]);
    const dwarfMat = new THREE.SpriteMaterial({
        map: dwarfTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity: 0.0
    });
    const dwarf = new THREE.Sprite(dwarfMat);
    dwarf.position.set(GALAXY_RADIUS * 0.90, 60 * GALAXY_SCALE, -GALAXY_RADIUS * 0.05);
    dwarf.scale.set(420 * GALAXY_SCALE, 210 * GALAXY_SCALE, 1);
    group.add(dwarf);

    // 5. Sparse deep-space background stars far beyond the Milky Way disk
    const bgCount = isMobile ? 900 : 2000;
    const bgGeo = new THREE.BufferGeometry();
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgSiz = new Float32Array(bgCount);
    for (let i = 0; i < bgCount; i++) {
        const i3 = i * 3;
        const r = 42000 + Math.random() * 34000;
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(2 * Math.random() - 1);
        bgPos[i3] = r * Math.sin(ph) * Math.cos(th);
        bgPos[i3 + 1] = r * Math.cos(ph);
        bgPos[i3 + 2] = r * Math.sin(ph) * Math.sin(th);
        const br = 0.22 + Math.random() * 0.40;
        bgCol[i3] = br * 0.94; bgCol[i3 + 1] = br * 0.96; bgCol[i3 + 2] = br;
        bgSiz[i] = 1.0 + Math.random() * 1.4;
    }
    bgGeo.setAttribute('position', new THREE.BufferAttribute(bgPos, 3));
    bgGeo.setAttribute('color', new THREE.BufferAttribute(bgCol, 3));
    bgGeo.setAttribute('size', new THREE.BufferAttribute(bgSiz, 1));
    const bgStarMat = new THREE.ShaderMaterial({
        uniforms: {
            uPixelRatio: galaxyUniforms.uPixelRatio,
            uOpacity: galaxyUniforms.uOpacity
        },
        vertexShader: `
            attribute float size;
            uniform float uPixelRatio;
            varying vec3 vColor;
            void main() {
                vColor = color;
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_PointSize = clamp(size * uPixelRatio, 1.0, 3.4);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: `
            uniform float uOpacity;
            varying vec3 vColor;
            void main() {
                float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
                if (r > 1.0) discard;
                gl_FragColor = vec4(vColor, exp(-r * r * 5.0) * uOpacity * 0.68);
            }
        `,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });
    const bgStars = new THREE.Points(bgGeo, bgStarMat);
    group.add(bgStars);

    // 6. Highlighted interactive SUN beacon on the Orion Spur (star flare + pulsing ring, no text)
    const sunMarkerMat = new THREE.SpriteMaterial({
        map: createSunBeaconTexture(),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        opacity: 0.0
    });
    const sunMarker = new THREE.Sprite(sunMarkerMat);
    sunMarker.position.copy(GALAXY_SUN_POS);
    sunMarker.scale.set(520 * GALAXY_SCALE, 520 * GALAXY_SCALE, 1);
    sunMarker.renderOrder = 10;
    group.add(sunMarker);

    const sunRingMat = new THREE.SpriteMaterial({
        map: createSunPulseRingTexture(),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        opacity: 0.0
    });
    const sunRing = new THREE.Sprite(sunRingMat);
    sunRing.position.copy(GALAXY_SUN_POS);
    sunRing.scale.set(540 * GALAXY_SCALE, 540 * GALAXY_SCALE, 1);
    sunRing.renderOrder = 11;
    group.add(sunRing);

    // 7. Real galactic orbit around Sagittarius A*: ~230 km/s (~230M yr), bobbing ~3.5x vertically across the disk
    const sunGalR = Math.hypot(GALAXY_SUN_POS.x, GALAXY_SUN_POS.z);
    const sunGalAng = Math.atan2(GALAXY_SUN_POS.z, GALAXY_SUN_POS.x);
    const galBobAmp = 44 * GALAXY_SCALE;
    const galBobCycles = 3.5;
    const galOrbitY = (ang) => GALAXY_SUN_POS.y + Math.sin((sunGalAng - ang) * galBobCycles) * galBobAmp;
    const galOrbitPts = [];
    for (let s = 0; s < 220; s++) {
        const a = (s / 220) * Math.PI * 2;
        galOrbitPts.push(new THREE.Vector3(Math.cos(a) * sunGalR, galOrbitY(a), Math.sin(a) * sunGalR));
    }
    const galOrbitMat = new THREE.LineBasicMaterial({
        color: 0xf4c977,
        transparent: true,
        depthWrite: false,
        opacity: 0.0
    });
    const galOrbitLoop = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(galOrbitPts), galOrbitMat);
    galOrbitLoop.renderOrder = 8;
    galOrbitLoop.visible = false;
    group.add(galOrbitLoop);

    const wakeSegs = 90;
    const wakePos = new Float32Array(wakeSegs * 3);
    const wakeCol = new Float32Array(wakeSegs * 3);
    const wakeArcSpan = Math.PI * 0.68; // ~122° wake trailing BEHIND CCW trailing-arm rotation (+angle = past)
    for (let i = 0; i < wakeSegs; i++) {
        const t = i / (wakeSegs - 1);
        const a = sunGalAng + t * wakeArcSpan;
        const i3 = i * 3;
        wakePos[i3] = Math.cos(a) * sunGalR;
        wakePos[i3 + 1] = galOrbitY(a);
        wakePos[i3 + 2] = Math.sin(a) * sunGalR;
        const fade = Math.pow(1.0 - t, 1.85);
        wakeCol[i3] = 1.0 * fade;
        wakeCol[i3 + 1] = 0.80 * fade;
        wakeCol[i3 + 2] = 0.36 * fade;
    }
    const wakeGeo = new THREE.BufferGeometry();
    wakeGeo.setAttribute('position', new THREE.BufferAttribute(wakePos, 3));
    wakeGeo.setAttribute('color', new THREE.BufferAttribute(wakeCol, 3));
    const galWakeMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        opacity: 0.0
    });
    const galWakeLine = new THREE.Line(wakeGeo, galWakeMat);
    galWakeLine.renderOrder = 9;
    galWakeLine.visible = false;
    group.add(galWakeLine);

    return {
        group,
        uniforms: galaxyUniforms,
        diskMat,
        coreGlowMat,
        dwarfMat,
        sunMarkerMat,
        sunRing,
        sunRingMat,
        galOrbitLoop,
        galOrbitMat,
        galWakeLine,
        galWakeMat
    };
}

function setGalaxyOpacity(alpha) {
    const a = Math.max(0, Math.min(1, alpha));
    galaxyRefs.uniforms.uOpacity.value = a;
    galaxyRefs.diskMat.opacity = a;
    galaxyRefs.coreGlowMat.opacity = a * 0.20;
    galaxyRefs.dwarfMat.opacity = a * 0.55;
    galaxyRefs.sunMarkerMat.opacity = a;
    galaxyRefs.sunRingMat.opacity = a * 0.85;
    galaxyRefs.galOrbitMat.opacity = a * 0.22;
    galaxyRefs.galWakeMat.opacity = a * 0.88;
}

function updateSunBeaconPulse(time, galaxyOpacity) {
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.5);
    const ringScale = (480 + pulse * 210) * GALAXY_SCALE;
    galaxyRefs.sunRing.scale.set(ringScale, ringScale, 1);
    galaxyRefs.sunRingMat.opacity = galaxyOpacity * (0.42 + 0.50 * (1.0 - pulse));
}

function smoothstep01(t) {
    const x = Math.max(0, Math.min(1, t));
    return x * x * (3 - 2 * x);
}

// --- 5C. REALISTIC DEEP-SPACE CELESTIAL DOME (MILKY WAY BAND, GREAT RIFT, ZODIACAL GLOW) ---
function buildDeepSpaceBackdrop() {
    const geo = new THREE.SphereGeometry(22000, isMobile ? 32 : 48, isMobile ? 20 : 32);
    const mat = new THREE.ShaderMaterial({
        uniforms: {
            uOpacity: { value: 1.0 }
        },
        vertexShader: `
            varying vec3 vDir;
            void main() {
                vDir = normalize(position);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uOpacity;
            varying vec3 vDir;
            ${GLSL_NOISE_3D}

            // Fast 3-octave FBM (smooth on mobile GPUs while keeping crisp cosmic cloud structure)
            float skyFbm(vec3 p) {
                float v = 0.0;
                float a = 0.5;
                for (int i = 0; i < 3; i++) {
                    v += a * noise3(p);
                    p = p * 2.12 + vec3(2.3, 5.1, 1.7);
                    a *= 0.5;
                }
                return v;
            }

            void main() {
                if (uOpacity < 0.004) discard;
                vec3 d = normalize(vDir);

                // Rotate ecliptic direction into the real 60.2° tilted Galactic frame
                float c = 0.4970; // cos(60.2°)
                float s = 0.8678; // sin(60.2°)
                vec3 g = vec3(d.x, d.y * c + d.z * s, -d.y * s + d.z * c);

                float lat = abs(g.y);
                float bandWide = exp(-lat * lat * 7.8);
                float bandCore = exp(-lat * lat * 32.0);

                // Organic Milky Way star clouds & Great Rift dark absorbing dust lanes
                float nLarge = skyFbm(g * 3.8 + vec3(1.4, 2.7, -0.8));
                float nFine = skyFbm(g * 9.5 + vec3(5.2, -1.9, 3.4));
                float cloud = smoothstep(0.24, 0.82, nLarge * 0.62 + nFine * 0.38);

                // Real Sagittarius galactic bulge glowing subtly amber toward (-0.55, 0.0, -0.83)
                vec3 sagDir = normalize(vec3(-0.55, 0.0, -0.83));
                float toCore = max(0.0, dot(g, sagDir));
                float bulge = pow(max(toCore, 0.0001), 5.5) * exp(-lat * lat * 12.0);

                // Dark Great Rift lane carving through the luminous central Milky Way ridge
                float riftWave = g.y + (nLarge - 0.5) * 0.16;
                float riftMask = exp(-riftWave * riftWave * 190.0) * smoothstep(0.40, 0.72, nFine) * (0.45 + 0.55 * toCore);

                // Faint deep-space color palette (low calibrated luminance so planet dark sides stay crisp!)
                vec3 spaceVoid = vec3(0.005, 0.008, 0.020);
                vec3 outerBlue = vec3(0.048, 0.068, 0.118);
                vec3 starCloud = vec3(0.115, 0.128, 0.175);
                vec3 coreAmber = vec3(0.215, 0.155, 0.098);
                vec3 nebRose = vec3(0.145, 0.055, 0.078);

                vec3 col = spaceVoid;
                col += mix(outerBlue, starCloud, cloud) * bandWide * (0.38 + 0.85 * cloud);
                col += coreAmber * (bulge * (0.65 + 0.55 * nLarge) + bandCore * cloud * 0.18 * (0.3 + 0.7 * toCore));

                // Delicate emission nebula pockets (Orion/Lagoon/Carina feel) along the Milky Way plane
                float h2 = smoothstep(0.66, 0.86, skyFbm(g * 7.2 + vec3(-3.1, 4.4, 2.2))) * bandCore;
                col += nebRose * h2 * 0.72;

                // Carve dark espresso Great Rift dust clouds across the band
                col *= mix(1.0, 0.22, clamp(riftMask * 0.92, 0.0, 0.92));

                // Very faint warm zodiacal glow hugging the ecliptic plane (sunlight scattered off inner dust)
                float eclipticGlow = exp(-d.y * d.y * 28.0) * (0.38 + 0.62 * smoothstep(0.25, 0.75, nLarge));
                col += vec3(0.030, 0.026, 0.022) * eclipticGlow;

                // Subtle distant Andromeda-style spiral galaxy smudge off the galactic plane
                vec3 andDir = normalize(vec3(0.68, 0.52, -0.52));
                vec3 toA = d - andDir;
                float aDist = length(vec2(toA.x * 1.0 + toA.z * 0.6, toA.y * 2.5));
                col += vec3(0.14, 0.13, 0.16) * exp(-aDist * aDist * 680.0);

                // Subtle Large Magellanic Cloud smudge in the southern galactic sky
                vec3 lmcDir = normalize(vec3(-0.32, -0.62, 0.72));
                float lmcD = length(d - lmcDir);
                col += vec3(0.075, 0.088, 0.125) * exp(-lmcD * lmcD * 140.0) * (0.6 + 0.6 * nFine);

                gl_FragColor = vec4(col, uOpacity);
            }
        `,
        side: THREE.BackSide,
        depthWrite: false,
        transparent: true
    });

    const dome = new THREE.Mesh(geo, mat);
    dome.renderOrder = -10;
    return { dome, mat };
}

// --- 6. BUILD SCENE GROUPS (SOLAR SYSTEM & DETAIL VIEW) ---
const systemRoot = new THREE.Group();
scene.add(systemRoot);

const deepSpaceRefs = buildDeepSpaceBackdrop();
systemRoot.add(deepSpaceRefs.dome);

const starfield = buildStarfield(isMobile ? 7000 : 14000, 3800, 12500);
systemRoot.add(starfield);

const galaxyRefs = buildMilkyWayGalaxy();
systemRoot.add(galaxyRefs.group);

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
            addSolarCorona(holder, body.r, true);
        } else if (body.atmoStrength > 0.2) {
            const halo = new THREE.Mesh(
                new THREE.SphereGeometry(body.r * 1.14, 32, 24),
                createAtmosphereHaloMaterial(body.atmoColor, body.atmoStrength * 0.95)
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
            const planetOrbitMat = new THREE.LineBasicMaterial({
                color: parseInt(body.accent.slice(1), 16),
                transparent: true,
                opacity: 0.45,
                depthWrite: false
            });
            orbitLinesGroup.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), planetOrbitMat));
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
        478, 645, 28,
        0.65, 2.2,
        [0x8f8376, 0x77706a, 0xa89888, 0x7f93a8, 0xb8a896]
    );
    solarGroup.add(outerBelt);

    const scatteredBelt = buildScatteredAsteroids(
        isMobile ? 320 : 650,
        660, 980,
        0.9, 2.6
    );
    solarGroup.add(scatteredBelt);

    const mainDust = buildWarmDustRing(isMobile ? 3500 : 7500, 124, 184, 12, 0.30, false);
    const outerDust = buildWarmDustRing(isMobile ? 3200 : 7000, 466, 656, 30, 0.24, true);
    const innerDust = buildWarmDustRing(isMobile ? 1200 : 2600, 28, 120, 7, 0.18, false);
    solarGroup.add(mainDust, outerDust, innerDust);

    return { mainBelt, outerBelt, scatteredBelt, mainDust, outerDust, innerDust };
}

const beltRefs = buildSolarSystemObjects();

// --- 6B. GALACTIC HELICAL MOTION (GPU TAPERED RIBBONS, REAL ~60° TILT, ~230 KM/S) ---
const HELIX_SEGMENTS = isMobile ? 180 : 320;
const HELIX_TRAIL_LENGTH = 1080;
// Exact zero-slip turn scale: Mercury ~7.0 coils, Earth ~4.4, Jupiter ~1.9, Neptune ~0.73
const HELIX_TURNS_PER_UNIT_SPEED = 14.5;
// Exact ecliptic-to-galactic plane tilt: 60.2° relative to the Sun's ~230 km/s Milky Way orbit
const GALACTIC_TILT_RAD = 60.2 * Math.PI / 180;
const HELIX_TRAVEL_DIR = new THREE.Vector3(
    -0.14,
    Math.sin(GALACTIC_TILT_RAD),
    Math.sqrt(Math.max(0, Math.cos(GALACTIC_TILT_RAD) ** 2 - 0.14 ** 2))
).normalize();
const HELIX_ORBIT_SPEED_MULT = 4.2;
const HELIX_STREAM_SPEED = 115.0; // visual streaming speed for interstellar stars & nebula clouds
const HELIX_BOX_HALF = 680;
const HELIX_BOX_DEPTH = 1100;

const helixGroup = new THREE.Group();
helixGroup.visible = false;
solarGroup.add(helixGroup);

const helixTrails = [];
let helixEnabled = false;
let helixStarDrift = 0;
let helixDriftMix = 0;
let _helixDustMat = null;

function buildHelixMotionObjects() {
    const perpA = new THREE.Vector3(1, 0, 0);
    const perpB = new THREE.Vector3().crossVectors(HELIX_TRAVEL_DIR, perpA).normalize();
    perpA.crossVectors(perpB, HELIX_TRAVEL_DIR).normalize();

    // 1. 9 GPU-accelerated camera-facing glowing tapered ribbons (Sun + 8 planets)
    // Infinite smoothness, zero CPU shifting, identical corkscrews at 30/60/120/144 Hz!
    for (let b = 0; b < BODIES.length; b++) {
        const body = BODIES[b];
        const isSun = b === 0;
        const turnSpan = isSun ? 0.0 : body.speed * HELIX_TURNS_PER_UNIT_SPEED * Math.PI * 2.0;
        const incSin = Math.sin(body.inc || 0);
        const segCount = HELIX_SEGMENTS;
        const vertCount = (segCount + 1) * 2;
        const positions = new Float32Array(vertCount * 3); // dummy bounding placeholder
        const aS = new Float32Array(vertCount);
        const aSide = new Float32Array(vertCount);
        const indices = new Uint16Array(segCount * 6);

        for (let i = 0; i <= segCount; i++) {
            const s = i / segCount;
            const vi = i * 2;
            aS[vi] = s;
            aSide[vi] = -1.0;
            aS[vi + 1] = s;
            aSide[vi + 1] = 1.0;
        }
        for (let i = 0; i < segCount; i++) {
            const vi = i * 2;
            const ii = i * 6;
            indices[ii] = vi;
            indices[ii + 1] = vi + 1;
            indices[ii + 2] = vi + 2;
            indices[ii + 3] = vi + 1;
            indices[ii + 4] = vi + 3;
            indices[ii + 5] = vi + 2;
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
        geo.setAttribute('aSide', new THREE.BufferAttribute(aSide, 1));
        if (geo.setIndex) geo.setIndex(new THREE.BufferAttribute(indices, 1));

        const baseWidth = isSun ? 11.5 : (b >= 5 ? 6.8 : 4.6);
        const tailWidth = isSun ? 2.8 : 1.2;
        const mat = new THREE.ShaderMaterial({
            uniforms: {
                uAngle: { value: orbitAngles[b] },
                uOrbitR: { value: body.orbitR },
                uIncSin: { value: incSin },
                uTurnSpan: { value: turnSpan },
                uTrailLen: { value: isSun ? HELIX_TRAIL_LENGTH * 1.15 : HELIX_TRAIL_LENGTH },
                uTravelDir: { value: HELIX_TRAVEL_DIR },
                uColor: { value: new THREE.Color(parseInt(body.accent.slice(1), 16)) },
                uHeadWidth: { value: baseWidth },
                uTailWidth: { value: tailWidth },
                uOpacity: { value: isSun ? 0.92 : (b >= 5 ? 0.86 : 0.78) }
            },
            vertexShader: `
                attribute float aS;
                attribute float aSide;
                uniform float uAngle;
                uniform float uOrbitR;
                uniform float uIncSin;
                uniform float uTurnSpan;
                uniform float uTrailLen;
                uniform vec3 uTravelDir;
                uniform float uHeadWidth;
                uniform float uTailWidth;
                varying float vS;
                varying float vSide;

                vec3 helixPos(float s) {
                    // Past angle is +s * uTurnSpan because prograde planets orbit CCW (-angle) from North
                    float a = uAngle + s * uTurnSpan;
                    float drift = s * uTrailLen;
                    // Real subtle sinusoidal vertical bobbing as the Sun crosses the galactic midplane
                    float bob = uTurnSpan < 0.01 ? sin(s * 6.28318 * 1.1) * 18.0 : 0.0;
                    return vec3(cos(a) * uOrbitR + bob, sin(a) * uOrbitR * uIncSin, sin(a) * uOrbitR) - uTravelDir * drift;
                }

                void main() {
                    float eps = 0.0025;
                    vec3 p = helixPos(aS);
                    vec3 pNext = helixPos(min(1.0, aS + eps));
                    vec3 pPrev = helixPos(max(0.0, aS - eps));
                    vec3 tangent = normalize(pNext - pPrev);

                    vec4 wp = modelMatrix * vec4(p, 1.0);
                    vec3 worldTan = normalize(mat3(modelMatrix) * tangent);
                    vec3 toCam = normalize(cameraPosition - wp.xyz);
                    vec3 sideDir = cross(worldTan, toCam);
                    float sLen = length(sideDir);
                    sideDir = sLen > 0.0001 ? sideDir / sLen : vec3(1.0, 0.0, 0.0);

                    float width = mix(uHeadWidth, uTailWidth, pow(max(aS, 0.0001), 0.72));
                    wp.xyz += sideDir * aSide * width;

                    vS = aS;
                    vSide = aSide;
                    gl_Position = projectionMatrix * viewMatrix * wp;
                }
            `,
            fragmentShader: `
                uniform vec3 uColor;
                uniform float uOpacity;
                varying float vS;
                varying float vSide;

                void main() {
                    float d = abs(vSide);
                    // Crisp, clean planet-colored filament with smooth fade and zero bright flash blobs
                    float core = exp(-d * d * 20.0);
                    float softEdge = exp(-d * d * 5.2) * 0.34;
                    float tailFade = pow(max(0.0001, 1.0 - vS), 1.32);

                    vec3 col = mix(uColor, vec3(1.0, 0.99, 0.96), core * 0.32);
                    float alpha = (core * 0.92 + softEdge) * tailFade * uOpacity;
                    if (alpha < 0.004) discard;
                    gl_FragColor = vec4(col, alpha);
                }
            `,
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide
        });

        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = isSun ? 6 : 5;
        helixGroup.add(mesh);
        helixTrails.push({ mesh, mat, turnSpan, trailLen: isSun ? HELIX_TRAIL_LENGTH * 1.15 : HELIX_TRAIL_LENGTH });
    }

    // 2. Soft pinpoint interstellar cosmic dust & passing foreground stars (NO glowing cloud blobs!)
    const dustCount = isMobile ? 420 : 900;
    const dPos = new Float32Array(dustCount * 3);
    const dCol = new Float32Array(dustCount * 3);
    const dSiz = new Float32Array(dustCount);
    const dSpd = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
        const i3 = i * 3;
        const u = (Math.random() - 0.5) * 2 * (HELIX_BOX_HALF * 1.45);
        const v = (Math.random() - 0.5) * 2 * (HELIX_BOX_HALF * 1.45);
        const w = (Math.random() - 0.5) * 2 * (HELIX_BOX_DEPTH * 1.25);
        dPos[i3] = perpA.x * u + perpB.x * v + HELIX_TRAVEL_DIR.x * w;
        dPos[i3 + 1] = perpA.y * u + perpB.y * v + HELIX_TRAVEL_DIR.y * w;
        dPos[i3 + 2] = perpA.z * u + perpB.z * v + HELIX_TRAVEL_DIR.z * w;
        const tint = Math.random();
        const cr = tint < 0.24 ? 1.0 : (tint < 0.68 ? 0.78 : 0.96);
        const cg = tint < 0.24 ? 0.85 : (tint < 0.68 ? 0.90 : 0.96);
        const cb = tint < 0.24 ? 0.62 : 1.0;
        const br = 0.34 + Math.random() * 0.66;
        dCol[i3] = cr * br; dCol[i3 + 1] = cg * br; dCol[i3 + 2] = cb * br;
        dSiz[i] = 1.6 + Math.random() * 3.4;
        dSpd[i] = 0.8 + Math.random() * 1.75;
    }

    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    dGeo.setAttribute('color', new THREE.BufferAttribute(dCol, 3));
    dGeo.setAttribute('size', new THREE.BufferAttribute(dSiz, 1));
    dGeo.setAttribute('aSpeed', new THREE.BufferAttribute(dSpd, 1));

    const dustMat = new THREE.ShaderMaterial({
        uniforms: {
            uDrift: { value: 0.0 },
            uWrapHalf: { value: HELIX_BOX_DEPTH * 1.25 },
            uTravelDir: { value: HELIX_TRAVEL_DIR },
            uPixelRatio: { value: Math.min(window.devicePixelRatio, maxPixelRatio) }
        },
        vertexShader: `
            attribute float size;
            attribute float aSpeed;
            uniform float uDrift;
            uniform float uWrapHalf;
            uniform vec3 uTravelDir;
            uniform float uPixelRatio;
            varying vec3 vColor;
            varying float vFade;
            void main() {
                vec3 p = position;
                float d = dot(p, uTravelDir);
                float wrapped = mod(d - uDrift * aSpeed + uWrapHalf, 2.0 * uWrapHalf) - uWrapHalf;
                p += uTravelDir * (wrapped - d);
                vFade = smoothstep(uWrapHalf, uWrapHalf * 0.68, abs(wrapped));
                vColor = color;
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                float perspective = clamp(620.0 / max(120.0, -mv.z), 0.55, 2.4);
                gl_PointSize = clamp(size * uPixelRatio * perspective, 1.2, 7.5);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: `
            varying vec3 vColor;
            varying float vFade;
            void main() {
                float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
                if (r > 1.0) discard;
                float a = exp(-r * r * 4.8) * vFade;
                gl_FragColor = vec4(vColor, a);
            }
        `,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });

    const dustPoints = new THREE.Points(dGeo, dustMat);
    dustPoints.frustumCulled = false;
    helixGroup.add(dustPoints);
    _helixDustMat = dustMat;
}

buildHelixMotionObjects();

function updateHelixMotion(dt) {
    // Sync each GPU ribbon directly to its planet's live angle — zero slip, zero lag!
    for (let b = 0; b < BODIES.length; b++) {
        helixTrails[b].mat.uniforms.uAngle.value = orbitAngles[b];
    }

    // Advance GPU drift for BOTH nearby cosmic dust motes & the full 14,000-star background
    helixStarDrift += HELIX_STREAM_SPEED * 2.4 * dt;
    if (_helixDustMat) {
        _helixDustMat.uniforms.uDrift.value = helixStarDrift;
    }
}

function setHelixEnabled(enabled) {
    helixEnabled = enabled;
    helixGroup.visible = isSolarSystemView && enabled;
    if (helixToggleBtn) {
        helixToggleBtn.textContent = enabled ? 'Helix: On' : 'Helix: Off';
        helixToggleBtn.classList.toggle('active', enabled);
    }
    if (enabled) {
        updateHelixMotion(0);
    }
}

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
            new THREE.SphereGeometry(view.radius * 1.14, 40, 32),
            createAtmosphereHaloMaterial(view.atmoColor, view.atmoStrength * 0.95)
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

// --- 7. VIEW SWITCHING ---
let currentViewIndex = SOLAR_VIEW_IDX;
let isSolarSystemView = true;
let isMilkyWayView = false;
let orbitsVisible = false;
let lastSolarGalaxyBlend = 0;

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

function setOrbitsVisible(visible) {
    orbitsVisible = visible;
    orbitLinesGroup.visible = isSolarSystemView && visible;
    if (galaxyRefs.galOrbitLoop) galaxyRefs.galOrbitLoop.visible = visible;
    if (galaxyRefs.galWakeLine) galaxyRefs.galWakeLine.visible = visible;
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
const handDeadZone = isMobile ? 0.0040 : 0.0026;
const handSensitivity = isMobile ? 18 : 20;
const handMaxDelta = isMobile ? 0.45 : 0.32;
const handMaxStep = 0.24;
const handMaxVelocity = 0.20;
const THUMBS_UP_HOLD_MS = 200;
const THUMBS_UP_MIN_FRAMES = isMobile ? 2 : 3;
const THUMBS_UP_RELEASE_GRACE_MS = isMobile ? 240 : 120;
const THUMBS_UP_COOLDOWN_MS = 550;
const MIN_HAND_SCORE = isMobile ? 0.62 : 0.70;
const MIN_PALM_SIZE = isMobile ? 0.05 : 0.06;
const HAND_LOST_GRACE_MS = isMobile ? 360 : 200;
const PINCH_ENTER_DELTA = isMobile ? 0.028 : 0.032;
const PINCH_ENTER_FRAMES = 2;
const PINCH_HOLD_MS = isMobile ? 340 : 180;
let thumbsUpDir = 0;
let thumbsUpStartTime = 0;
let thumbsUpFrames = 0;
let thumbsUpLastSeenTime = 0;
let thumbsUpArmed = true;

let expansionFactor = 0;
let smoothedExpansion = 0;
let prevNormPinch = null;
let smoothedNormPinch = null;
let pinchMoveFrames = 0;
let pinchActive = false;
let pinchLastMoveTime = 0;
let handLastSeenTime = 0;
let gestureZoomActive = false;
let touchExpansion = 0;
let userZoomOffset = 0;
let lastSwitchTime = 0;

let focusedPlanetIdx = -1;
let pivotGlide = 1;
let cameraGlideActive = false;
let _camFromZ = DEFAULT_SOLAR_CAM_Z;
let focusBeforeClick = -1;
const _pivotFromLocal = new THREE.Vector3();
const _renderedLocalPivot = new THREE.Vector3();

let solarEntryGlide = 1;
let solarEntryFromZ = GALAXY_CAM_DEFAULT_Z;
let solarEntryFromRotX = GALAXY_DEFAULT_TILT_X;
let solarEntryFromRotY = 0;

function enterSolarGlide() {
    if (solarEntryGlide < 1) return;
    // Capture exact current camera Z & rotation so clicking the Sun beacon glides straight in
    // on a single ease-in-out cubic curve — zero snap, zero zoom-out-first.
    solarEntryFromZ = Math.max(DEFAULT_SOLAR_CAM_Z, camera.position.z);
    solarEntryFromRotX = systemRoot.rotation.x;
    solarEntryFromRotY = systemRoot.rotation.y;
    solarEntryGlide = 0;

    isMilkyWayView = false;
    isSolarSystemView = true;
    currentViewIndex = SOLAR_VIEW_IDX;
    focusedPlanetIdx = -1;
    pivotGlide = 1;
    cameraGlideActive = false;
    _pivotFromLocal.set(0, 0, 0);
    _renderedLocalPivot.set(0, 0, 0);
    userZoomOffset = 0;
    touchExpansion = 0;
    expansionFactor = 0;
    smoothedExpansion = 0;
    prevNormPinch = null;
    gestureZoomActive = false;
    handVelocity.x = 0;
    handVelocity.y = 0;
    handRotation.x = 0;
    handRotation.y = 0;
    ambientSpinY = solarEntryFromRotY;
    orbitLinesGroup.visible = orbitsVisible;
    solarGroup.visible = true;
    galaxyRefs.group.visible = true;
}

function cancelSolarEntryGlide() {
    if (solarEntryGlide >= 1) return;
    solarEntryGlide = 1;
    const baseTiltX = DEFAULT_SOLAR_TILT_X + (GALAXY_DEFAULT_TILT_X - DEFAULT_SOLAR_TILT_X) * lastSolarGalaxyBlend;
    handRotation.x = systemRoot.rotation.x - baseTiltX;
    handRotation.y = 0;
    ambientSpinY = systemRoot.rotation.y;
    userZoomOffset = camera.position.z - DEFAULT_SOLAR_CAM_Z;
}

function focusSolarPlanet(clickedIdx) {
    if (clickedIdx === focusedPlanetIdx) return;
    cancelSolarEntryGlide();
    // Always glide straight from the exact current pivot & camera Z — zero snap, zero zoom-out.
    _pivotFromLocal.copy(_renderedLocalPivot);
    _camFromZ = camera.position.z;
    pivotGlide = 0;
    cameraGlideActive = true;
    userZoomOffset = 0;
    gestureZoomActive = false;
    handVelocity.x *= 0.25;
    handVelocity.y *= 0.25;
    focusedPlanetIdx = clickedIdx >= 0 ? clickedIdx : -1;
}

function resetCameraState(resetFocus = true) {
    solarEntryGlide = 1;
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
        pivotGlide = 1;
        cameraGlideActive = false;
        _pivotFromLocal.set(0, 0, 0);
        _renderedLocalPivot.set(0, 0, 0);
        systemRoot.position.set(0, 0, 0);
    }
}

function getDetailBaseCamZ(view) {
    let base = Math.max(140, view.radius * 3.6);
    if (view.moons && view.moons.length > 0) {
        const farthest = Math.max(...view.moons.map((m) => m.orbitR + m.r));
        base = Math.max(base, farthest * 2.1);
    }
    return base;
}

function getZoomRange(view) {
    if (isMilkyWayView) {
        // Same full cosmic envelope as Solar System so zooming in dives straight into the planets
        return {
            baseZ: GALAXY_CAM_DEFAULT_Z,
            minZ: 42,
            maxGestureZ: GALAXY_CAM_MAX_Z
        };
    }
    if (isSolarSystemView) {
        if (focusedPlanetIdx >= 0) {
            const planetR = BODIES[focusedPlanetIdx].r;
            return {
                baseZ: FOCUS_CAM_DISTANCE + planetR * 3.0,
                minZ: Math.max(8, planetR * 2.1 + 4),
                maxGestureZ: 1050
            };
        }
        return {
            baseZ: DEFAULT_SOLAR_CAM_Z,
            minZ: 42,
            maxGestureZ: SOLAR_MAX_ZOOM_Z
        };
    }
    const baseZ = getDetailBaseCamZ(view);
    return {
        baseZ,
        minZ: view.radius * 1.65,
        // Match Saturn's dramatic wide-to-close zoom ratio on every planet, Sun, and Moon
        maxGestureZ: Math.max(baseZ, view.radius * 11.0)
    };
}

function syncExpansionFromCurrentCamera() {
    const { minZ, maxGestureZ } = getZoomRange(PLANET_VIEWS[currentViewIndex]);
    const clampedZ = Math.max(minZ, Math.min(maxGestureZ, camera.position.z));
    const zoomNorm = Math.log(maxGestureZ / clampedZ) / Math.log(maxGestureZ / minZ);
    const exp = Math.max(0, Math.min(2.2, zoomNorm * 2.2));
    touchExpansion = exp;
    expansionFactor = 0;
    smoothedExpansion = 0;
}

function switchView(index) {
    currentViewIndex = (index + PLANET_VIEWS.length) % PLANET_VIEWS.length;
    const view = PLANET_VIEWS[currentViewIndex];

    if (view.isMilkyWay) {
        isMilkyWayView = true;
        isSolarSystemView = false;
        lastSolarGalaxyBlend = 1;
        clearDetailGroup();
        resetCameraState(true);
        solarGroup.visible = false;
        detailGroup.visible = false;
        orbitLinesGroup.visible = false;
        starfield.visible = false;
        deepSpaceRefs.dome.visible = false;
        deepSpaceRefs.mat.uniforms.uOpacity.value = 0.0;
        if (starfield.material.uniforms.uOpacity) starfield.material.uniforms.uOpacity.value = 0.0;
        if (starfield.material.uniforms.uDriftMix) starfield.material.uniforms.uDriftMix.value = 0.0;
        helixDriftMix = 0;
        galaxyRefs.group.visible = true;
        galaxyRefs.group.position.set(0, 0, 0);
        setGalaxyOpacity(1.0);
        systemRoot.position.set(0, 0, 0);
        systemRoot.rotation.set(GALAXY_DEFAULT_TILT_X, 0, 0);
        camera.position.set(0, 0, GALAXY_CAM_DEFAULT_Z);
        bloomPass.strength = 0.25;
        bloomPass.threshold = 0.82;
        setTitleTheme('Milky Way', '#e8d4b0', 'Drag to rotate · Scroll in for Solar System · Click highlighted Sun');
    } else if (view.isSolarSystem) {
        isMilkyWayView = false;
        isSolarSystemView = true;
        lastSolarGalaxyBlend = 0;
        clearDetailGroup();
        solarGroup.visible = true;
        solarGroup.position.set(0, 0, 0);
        detailGroup.visible = false;
        orbitLinesGroup.visible = orbitsVisible;
        starfield.visible = true;
        deepSpaceRefs.dome.visible = true;
        deepSpaceRefs.mat.uniforms.uOpacity.value = 1.0;
        if (starfield.material.uniforms.uOpacity) starfield.material.uniforms.uOpacity.value = 1.0;
        galaxyRefs.group.visible = false;
        setGalaxyOpacity(0.0);
        solarPointLight.position.set(0, 0, 0);
        systemRoot.position.set(0, 0, 0);
        systemRoot.rotation.set(DEFAULT_SOLAR_TILT_X, 0, 0);
        camera.position.set(0, 0, DEFAULT_SOLAR_CAM_Z);
        bloomPass.strength = 0.36;
        bloomPass.threshold = 0.78;
        setTitleTheme('Solar System', '#ffbb55', 'Drag to rotate · Scroll out for Milky Way · Double-click a planet');
    } else {
        isMilkyWayView = false;
        isSolarSystemView = false;
        lastSolarGalaxyBlend = 0;
        resetCameraState(true);
        solarGroup.visible = false;
        solarGroup.position.set(0, 0, 0);
        detailGroup.visible = true;
        starfield.visible = true;
        deepSpaceRefs.dome.visible = true;
        deepSpaceRefs.mat.uniforms.uOpacity.value = 1.0;
        if (starfield.material.uniforms.uOpacity) starfield.material.uniforms.uOpacity.value = 1.0;
        if (starfield.material.uniforms.uDriftMix) starfield.material.uniforms.uDriftMix.value = 0.0;
        helixDriftMix = 0;
        galaxyRefs.group.visible = false;
        setGalaxyOpacity(0.0);
        systemRoot.position.set(0, 0, 0);
        systemRoot.rotation.set(0.14, 0, 0);
        camera.position.set(0, 0, getDetailBaseCamZ(view));
        bloomPass.strength = view.kind === 0 ? 0.56 : 0.32;
        bloomPass.threshold = view.kind === 0 ? 0.68 : 0.78;
        buildDetailView(view);
    }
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
        x: solarGroup.position.x + Math.cos(a) * body.orbitR,
        y: solarGroup.position.y + Math.sin(a) * body.orbitR * Math.sin(body.inc || 0),
        z: solarGroup.position.z + Math.sin(a) * body.orbitR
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

function isPointNearGalaxySun(screenX, screenY) {
    const gx = GALAXY_SUN_POS.x + galaxyRefs.group.position.x;
    const gy = GALAXY_SUN_POS.y + galaxyRefs.group.position.y;
    const gz = GALAXY_SUN_POS.z + galaxyRefs.group.position.z;
    const s = projectToScreen(gx, gy, gz);
    const hitR = isMobile ? 64 : 56;
    return Math.hypot(s.x - screenX, s.y - screenY) < hitR;
}

function returnFromDetailView() {
    const targetBodyIdx = currentViewIndex === MOON_VIEW_IDX ? 3 : BODY_TO_PLANET_VIEW.indexOf(currentViewIndex);
    resetCameraState(false);
    switchView(SOLAR_VIEW_IDX);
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
            // Seed pinch expansion from current camera distance so pinching never jumps
            cancelSolarEntryGlide();
            syncExpansionFromCurrentCamera();
            gestureZoomActive = true;
        }
    }, { passive: true });

    renderer.domElement.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (e.touches.length === 1 && !wasMultiTouch) {
            const x = e.touches[0].clientX;
            const y = e.touches[0].clientY;
            if (Math.hypot(x - touchDownX, y - touchDownY) > TAP_MOVE_THRESHOLD_PX) {
                touchMoved = true;
                cancelSolarEntryGlide();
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
            if (!wasMultiTouch) {
                syncExpansionFromCurrentCamera();
                initialPinchDistance = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY
                );
            }
            wasMultiTouch = true;
            touchMoved = true;
            cancelSolarEntryGlide();
            const distance = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            touchExpansion = Math.max(0, Math.min(2.2, touchExpansion + (distance - initialPinchDistance) * 0.012));
            gestureZoomActive = true;
            cameraGlideActive = false;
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
            if (isMilkyWayView) {
                if (isPointNearGalaxySun(touchDownX, touchDownY)) {
                    enterSolarGlide();
                    lastTapTime = 0;
                    return;
                }
            } else if (isSolarSystemView) {
                if (lastSolarGalaxyBlend > 0.45 && isPointNearGalaxySun(touchDownX, touchDownY)) {
                    enterSolarGlide();
                    lastTapTime = 0;
                    return;
                }
                if (lastSolarGalaxyBlend < 0.45 && solarEntryGlide >= 1) {
                    focusSolarPlanet(findClickedPlanet(touchDownX, touchDownY));
                }
            }
            lastTapTime = now;
        } else {
            focusedPlanetIdx = focusBeforeTap;
            if (isMilkyWayView) {
                if (isPointNearGalaxySun(touchDownX, touchDownY)) {
                    enterSolarGlide();
                }
            } else if (isSolarSystemView) {
                const clickedIdx = lastSolarGalaxyBlend < 0.45 ? findClickedPlanet(touchDownX, touchDownY) : -1;
                if (clickedIdx >= 0 && clickedIdx < BODY_TO_PLANET_VIEW.length) {
                    focusedPlanetIdx = -1;
                    switchView(BODY_TO_PLANET_VIEW[clickedIdx]);
                } else if (lastSolarGalaxyBlend > 0.45 && isPointNearGalaxySun(touchDownX, touchDownY)) {
                    enterSolarGlide();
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
let mouseDragged = false;
if (!isMobile) {
    let lastMouseX = 0;
    let lastMouseY = 0;
    let mouseDownX = 0;
    let mouseDownY = 0;
    const mouseSensitivity = 0.008;

    renderer.domElement.addEventListener('mousedown', (e) => {
        if (e.button === 0) {
            isMouseDragging = true;
            mouseDragged = false;
            lastMouseX = mouseDownX = e.clientX;
            lastMouseY = mouseDownY = e.clientY;
            renderer.domElement.style.cursor = 'grabbing';
        }
    });

    renderer.domElement.addEventListener('mousemove', (e) => {
        if (isMouseDragging) {
            if (Math.hypot(e.clientX - mouseDownX, e.clientY - mouseDownY) > 6) {
                mouseDragged = true;
                cancelSolarEntryGlide();
            }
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
        } else if (isMilkyWayView) {
            renderer.domElement.style.cursor = isPointNearGalaxySun(e.clientX, e.clientY) ? 'pointer' : 'default';
        } else if (isSolarSystemView) {
            if (lastSolarGalaxyBlend > 0.45) {
                renderer.domElement.style.cursor = isPointNearGalaxySun(e.clientX, e.clientY) ? 'pointer' : 'default';
            } else {
                renderer.domElement.style.cursor = findClickedPlanet(e.clientX, e.clientY) >= 0 ? 'pointer' : 'default';
            }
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
    cancelSolarEntryGlide();
    const { baseZ, minZ, maxGestureZ } = getZoomRange(PLANET_VIEWS[currentViewIndex]);
    cameraGlideActive = false;
    if (gestureZoomActive) {
        // Carry over current pinch zoom distance so switching to wheel never jumps back to baseZ
        userZoomOffset = camera.position.z - baseZ;
        gestureZoomActive = false;
    }
    // Exponential zoom scales smoothly across the full gulf (Mercury -> Solar System -> interstellar void -> Milky Way)
    const currentTargetZ = Math.max(minZ, Math.min(maxGestureZ, baseZ + userZoomOffset));
    const zoomFactor = Math.exp(e.deltaY * 0.0018);
    const nextZ = Math.max(minZ, Math.min(maxGestureZ, currentTargetZ * zoomFactor));
    userZoomOffset = nextZ - baseZ;
}, { passive: false });

renderer.domElement.addEventListener('click', (e) => {
    if (isMobile) return;
    if (mouseDragged) {
        mouseDragged = false;
        return;
    }
    if (isMilkyWayView) {
        if (isPointNearGalaxySun(e.clientX, e.clientY)) {
            enterSolarGlide();
        }
        return;
    }
    if (!isSolarSystemView) return;
    if (lastSolarGalaxyBlend > 0.45) {
        if (isPointNearGalaxySun(e.clientX, e.clientY)) {
            enterSolarGlide();
        }
        return;
    }
    if (solarEntryGlide < 1) return;
    focusBeforeClick = focusedPlanetIdx;
    focusSolarPlanet(findClickedPlanet(e.clientX, e.clientY));
});

renderer.domElement.addEventListener('dblclick', (e) => {
    if (isMobile) return;
    if (isMilkyWayView) {
        if (isPointNearGalaxySun(e.clientX, e.clientY)) {
            enterSolarGlide();
        }
        return;
    }
    if (isSolarSystemView) {
        if (lastSolarGalaxyBlend > 0.45) {
            if (isPointNearGalaxySun(e.clientX, e.clientY)) {
                enterSolarGlide();
            }
            return;
        }
        if (solarEntryGlide < 1) return;
        focusedPlanetIdx = focusBeforeClick;
        const clickedIdx = findClickedPlanet(e.clientX, e.clientY);
        if (clickedIdx >= 0 && clickedIdx < BODY_TO_PLANET_VIEW.length) {
            focusedPlanetIdx = -1;
            switchView(BODY_TO_PLANET_VIEW[clickedIdx]);
        }
    } else {
        returnFromDetailView();
    }
});

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && focusedPlanetIdx >= 0) {
        focusSolarPlanet(-1);
    } else if (e.key === 'ArrowRight') {
        focusedPlanetIdx = -1;
        switchView(currentViewIndex + 1);
    } else if (e.key === 'ArrowLeft') {
        focusedPlanetIdx = -1;
        switchView(currentViewIndex - 1);
    } else if (e.key.toLowerCase() === 'o') {
        setOrbitsVisible(!orbitsVisible);
    } else if (e.key.toLowerCase() === 'h') {
        setHelixEnabled(!helixEnabled);
    } else if (e.key >= '0' && e.key <= '9') {
        const idx = parseInt(e.key, 10);
        if (idx < PLANET_VIEWS.length) {
            focusedPlanetIdx = -1;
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

if (helixToggleBtn) {
    helixToggleBtn.addEventListener('click', () => setHelixEnabled(!helixEnabled));
}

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
    if (_helixDustMat && _helixDustMat.uniforms.uPixelRatio) _helixDustMat.uniforms.uPixelRatio.value = pr;
    if (galaxyRefs.uniforms.uPixelRatio) galaxyRefs.uniforms.uPixelRatio.value = pr;
    for (const dust of [beltRefs.mainDust, beltRefs.outerDust, beltRefs.innerDust]) {
        if (dust.material.uniforms.uPixelRatio) dust.material.uniforms.uPixelRatio.value = pr;
    }
});

// --- 12. MEDIAPIPE HAND TRACKING (NATIVE GETUSERMEDIA LOOP, THROTTLED, ZERO GHOST LOOPS) ---
let cameraEnabled = true;
let cameraSessionId = 0;
let frameSessionId = 0;
let isSendingFrame = false;
let handLoopRafId = null;
let lastHandFrameTime = 0;
const minHandFrameMs = isMobile ? 55 : 33; // ~18 FPS mobile / ~30 FPS desktop keeps WebGL silky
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
    smoothedNormPinch = null;
    pinchMoveFrames = 0;
    pinchActive = false;
    pinchLastMoveTime = 0;
    handLastSeenTime = 0;
    thumbsUpDir = 0;
    thumbsUpStartTime = 0;
    thumbsUpFrames = 0;
    thumbsUpLastSeenTime = 0;
    thumbsUpArmed = true;
    clearWebcamOverlay();
}

function isThumbsUp(landmarks) {
    if (pinchActive) return false;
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
        return tipDist < pipDist * 1.06 || tipToMcp < 0.56;
    };

    return (
        isFingerCurled(5, 6, 8) &&
        isFingerCurled(9, 10, 12) &&
        isFingerCurled(13, 14, 16) &&
        isFingerCurled(17, 18, 20)
    );
}

function stopCameraLoop() {
    if (handLoopRafId !== null) {
        cancelAnimationFrame(handLoopRafId);
        handLoopRafId = null;
    }
}

function stopWebcamTracks() {
    stopCameraLoop();
    if (videoElement.srcObject) {
        videoElement.srcObject.getTracks().forEach((t) => t.stop());
        videoElement.srcObject = null;
    }
}

function setCameraEnabled(enabled) {
    cameraEnabled = enabled;
    cameraSessionId++;
    cameraToggleBtn.textContent = enabled ? 'Camera: On' : 'Camera: Off';
    cameraToggleBtn.classList.toggle('active', !enabled);
    videoElement.classList.toggle('hidden', !enabled);
    if (webcamOverlay) webcamOverlay.classList.toggle('hidden', !enabled);

    if (!enabled) {
        // Preserve current zoom position cleanly when disabling camera during a pinch zoom
        if (gestureZoomActive) {
            const { baseZ } = getZoomRange(PLANET_VIEWS[currentViewIndex]);
            userZoomOffset = camera.position.z - baseZ;
            gestureZoomActive = false;
        }
        expansionFactor = 0;
        smoothedExpansion = 0;
        isSendingFrame = false;
        resetHandTrackingState();
        stopWebcamTracks();
        hideLoadingOverlay();
        setCameraStatus('');
    } else {
        setCameraStatus('');
        startHandTracking();
    }
}

cameraToggleBtn.addEventListener('click', () => {
    setCameraEnabled(!cameraEnabled);
});

function startHandLoop(mySessionId) {
    stopCameraLoop();
    const tick = (ts) => {
        if (!cameraEnabled || mySessionId !== cameraSessionId) {
            handLoopRafId = null;
            return;
        }
        handLoopRafId = requestAnimationFrame(tick);
        if (document.hidden || isSendingFrame || !hands) return;
        if (videoElement.readyState < 2 || videoElement.videoWidth === 0) return;
        if (ts - lastHandFrameTime < minHandFrameMs) return;
        lastHandFrameTime = ts;
        isSendingFrame = true;
        frameSessionId = mySessionId;
        hands.send({ image: videoElement })
            .catch(() => { /* ignore transient frame errors */ })
            .finally(() => { isSendingFrame = false; });
    };
    handLoopRafId = requestAnimationFrame(tick);
}

function startHandTracking() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        hideLoadingOverlay();
        cameraEnabled = false;
        cameraToggleBtn.textContent = 'Camera: Off';
        cameraToggleBtn.classList.add('active');
        videoElement.classList.add('hidden');
        if (webcamOverlay) webcamOverlay.classList.add('hidden');
        setCameraStatus(isMobile ? 'Camera needs HTTPS on mobile · Touch active' : 'No camera · Mouse active');
        return;
    }
    if (typeof Hands === 'undefined') {
        hideLoadingOverlay();
        videoElement.classList.add('hidden');
        if (webcamOverlay) webcamOverlay.classList.add('hidden');
        cameraToggleBtn.textContent = 'Camera: N/A';
        cameraToggleBtn.disabled = true;
        setCameraStatus('Hand tracking unavailable (offline)');
        return;
    }

    // Ensure inline silent playback on iOS Safari & Android WebViews
    videoElement.setAttribute('playsinline', '');
    videoElement.setAttribute('webkit-playsinline', '');
    videoElement.muted = true;

    if (!handTrackingInitialized) {
        hands = new Hands({ locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}` });
        hands.setOptions({
            maxNumHands: 2,
            modelComplexity: isMobile ? 0 : 1,
            minDetectionConfidence: isMobile ? 0.62 : 0.72,
            minTrackingConfidence: isMobile ? 0.56 : 0.65
        });

        hands.onResults((results) => {
            if (!cameraEnabled || frameSessionId !== cameraSessionId) return;
            hideLoadingOverlay();
            setCameraStatus('');

            const now = Date.now();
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
                clearWebcamOverlay();
                lastHandPos = null;
                smoothedHandPos = null;
                pinchMoveFrames = 0;
                // Keep thumbs-up & pinch state across brief 1-2 frame drops (e.g., during heavy Helix GPU load)
                if (now - handLastSeenTime >= HAND_LOST_GRACE_MS) {
                    resetHandTrackingState();
                }
                return;
            }
            handLastSeenTime = now;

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
                prevNormPinch = null;
                smoothedNormPinch = null;
                pinchMoveFrames = 0;
                pinchActive = false;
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
                else {
                    lastHandPos = null;
                    smoothedHandPos = null;
                    prevNormPinch = null;
                    smoothedNormPinch = null;
                    pinchMoveFrames = 0;
                    pinchActive = false;
                    activeHandLabel = handednessList[0].label;
                }
            } else {
                activeHandLabel = handednessList[0].label;
            }

            const lm = landmarksList[controlIdx];
            const { palmSize, center } = getPalmMetrics(lm);

            // Pinch zoom with pre-smoothed normPinch + hysteresis: silky, zero jitter, instant response
            const pinchDist = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y);
            const rawNormPinch = pinchDist / palmSize;
            if (smoothedNormPinch === null) smoothedNormPinch = rawNormPinch;
            else {
                const pSpeed = Math.abs(rawNormPinch - smoothedNormPinch);
                const pAlpha = pSpeed > 0.08 ? 0.62 : 0.28;
                smoothedNormPinch += (rawNormPinch - smoothedNormPinch) * pAlpha;
            }
            const normPinch = smoothedNormPinch;
            const pinchDelta = prevNormPinch === null ? 0 : Math.abs(normPinch - prevNormPinch);
            prevNormPinch = normPinch;

            if (pinchDelta > PINCH_ENTER_DELTA) {
                pinchMoveFrames++;
                pinchLastMoveTime = now;
            } else if (now - pinchLastMoveTime > PINCH_HOLD_MS) {
                pinchMoveFrames = 0;
                pinchActive = false;
            }

            if (!pinchActive && (pinchMoveFrames >= PINCH_ENTER_FRAMES || pinchDelta > 0.085)) {
                pinchActive = true;
                pinchLastMoveTime = now;
                // Seed smoothedExpansion from the current camera zoom so starting a pinch never jumps
                const { minZ, maxGestureZ } = getZoomRange(PLANET_VIEWS[currentViewIndex]);
                const clampedZ = Math.max(minZ, Math.min(maxGestureZ, camera.position.z));
                const zoomNorm = Math.log(maxGestureZ / clampedZ) / Math.log(maxGestureZ / minZ);
                smoothedExpansion = Math.max(0, Math.min(2.2, zoomNorm * 2.2));
            }

            if (pinchActive) {
                const rawExp = Math.max(0, Math.min(2.2, (normPinch - 0.35) * 1.9));
                const zAlpha = pinchDelta > 0.06 ? 0.56 : 0.34;
                smoothedExpansion += (rawExp - smoothedExpansion) * zAlpha;
                expansionFactor = smoothedExpansion;
                touchExpansion = 0;
                gestureZoomActive = true;
                cameraGlideActive = false;
                cancelSolarEntryGlide();
                userZoomOffset = 0;
                lastHandPos = { x: center.x, y: center.y };
                smoothedHandPos = { x: center.x, y: center.y };
                handVelocity.x = 0;
                handVelocity.y = 0;
                return;
            }

            // One-Euro–style adaptive velocity smoothing:
            // rock-steady zero-tremor when moving slowly, instant 1:1 tracking on fast swipes.
            if (smoothedHandPos === null) smoothedHandPos = { x: center.x, y: center.y };
            else {
                const moveSpeed = Math.hypot(center.x - smoothedHandPos.x, center.y - smoothedHandPos.y);
                const t = Math.max(0, Math.min(1, (moveSpeed - 0.010) / 0.045));
                const adaptiveAlpha = 0.22 + (0.78 - 0.22) * t;
                smoothedHandPos.x += (center.x - smoothedHandPos.x) * adaptiveAlpha;
                smoothedHandPos.y += (center.y - smoothedHandPos.y) * adaptiveAlpha;
            }

            if (lastHandPos !== null) {
                const rawDx = smoothedHandPos.y - lastHandPos.y;
                const rawDy = -(smoothedHandPos.x - lastHandPos.x);
                if (Math.hypot(rawDx, rawDy) <= handMaxDelta) {
                    // Distance-independent sensitivity normalized to a comfortable palm size (0.15)
                    const distScale = Math.max(0.75, Math.min(1.55, 0.15 / Math.max(0.08, palmSize)));
                    const effSens = handSensitivity * distScale;

                    // Soft dead-zone subtraction: movement begins seamlessly at 0.000 (zero notch/pop!)
                    const ax = Math.abs(rawDx);
                    const ay = Math.abs(rawDy);
                    if (ax > handDeadZone || ay > handDeadZone) {
                        cancelSolarEntryGlide();
                    }
                    if (ax > handDeadZone) {
                        const rawStep = Math.sign(rawDx) * (ax - handDeadZone) * effSens;
                        const d = Math.sign(rawStep) * Math.min(Math.abs(rawStep), handMaxStep);
                        handRotation.x += d;
                        const vx = handVelocity.x * 0.45 + d * 0.55;
                        handVelocity.x = Math.sign(vx) * Math.min(Math.abs(vx), handMaxVelocity);
                    } else handVelocity.x *= 0.72;
                    if (ay > handDeadZone) {
                        const rawStep = Math.sign(rawDy) * (ay - handDeadZone) * effSens;
                        const d = Math.sign(rawStep) * Math.min(Math.abs(rawStep), handMaxStep);
                        handRotation.y += d;
                        const vy = handVelocity.y * 0.45 + d * 0.55;
                        handVelocity.y = Math.sign(vy) * Math.min(Math.abs(vy), handMaxVelocity);
                    } else handVelocity.y *= 0.72;
                }
            }
            lastHandPos = { x: smoothedHandPos.x, y: smoothedHandPos.y };
        });

        handTrackingInitialized = true;
    }

    // Cleanly start a fresh native getUserMedia stream tied to this cameraSessionId
    stopWebcamTracks();
    isSendingFrame = false;
    lastHandFrameTime = 0;

    const mySessionId = cameraSessionId;
    const isPortraitMobile = isMobile && window.innerHeight > window.innerWidth;
    const camWidth = isMobile ? (isPortraitMobile ? 360 : 480) : 640;
    const camHeight = isMobile ? (isPortraitMobile ? 480 : 360) : 480;

    navigator.mediaDevices.getUserMedia({
        video: {
            facingMode: 'user',
            width: { ideal: camWidth },
            height: { ideal: camHeight }
        },
        audio: false
    }).then((stream) => {
        // If user toggled Camera Off or toggled again while permission was pending, discard cleanly
        if (!cameraEnabled || mySessionId !== cameraSessionId) {
            stream.getTracks().forEach((t) => t.stop());
            return;
        }
        videoElement.srcObject = stream;
        const playPromise = videoElement.play();
        if (playPromise && typeof playPromise.then === 'function') {
            playPromise.then(() => {
                if (cameraEnabled && mySessionId === cameraSessionId) startHandLoop(mySessionId);
            }).catch(() => {
                if (cameraEnabled && mySessionId === cameraSessionId) startHandLoop(mySessionId);
            });
        } else {
            startHandLoop(mySessionId);
        }
    }).catch(() => {
        if (mySessionId !== cameraSessionId) return;
        cameraEnabled = false;
        cameraToggleBtn.textContent = 'Camera: Off';
        cameraToggleBtn.classList.add('active');
        videoElement.classList.add('hidden');
        if (webcamOverlay) webcamOverlay.classList.add('hidden');
        hideLoadingOverlay();
        setCameraStatus('No camera · Mouse / touch active');
    });
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        resetHandTrackingState();
        isSendingFrame = false;
    } else if (cameraEnabled && videoElement.srcObject && handLoopRafId === null) {
        startHandLoop(cameraSessionId);
    }
});

switchView(SOLAR_VIEW_IDX);
// Start camera enabled automatically right after the first rendered frame so WebGL loads at 60fps
setTimeout(() => {
    if (cameraEnabled) startHandTracking();
}, 250);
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
const _pivotOffset = new THREE.Vector3();

function animate() {
    requestAnimationFrame(animate);
    const time = clock.getElapsedTime();
    const dt = prevTime === 0 ? 1 / 60 : Math.min(time - prevTime, 0.05);
    prevTime = time;
    const dtScale = Math.min(dt * 60, 3);

    sharedShaderUniforms.uTime.value = time;

    // Frame-rate independent inertial coasting (feels identical at 30 / 60 / 120 / 144 Hz)
    if (lastHandPos === null && !isMouseDragging) {
        handRotation.x += handVelocity.x * dtScale;
        handRotation.y += handVelocity.y * dtScale;
        const drag = Math.pow(0.90, dtScale);
        handVelocity.x *= drag;
        handVelocity.y *= drag;
        if (Math.abs(handVelocity.x) < 0.0001) handVelocity.x = 0;
        if (Math.abs(handVelocity.y) < 0.0001) handVelocity.y = 0;
    }

    const activeExpansion = Math.max(expansionFactor, touchExpansion);
    const isFocusActive = isSolarSystemView && focusedPlanetIdx >= 0;

    if (isSolarSystemView) {
        // Update planets & Sun: real CCW prograde orbits from North Ecliptic Pole + Venus retrograde spin
        const helixSpeedMult = helixEnabled ? HELIX_ORBIT_SPEED_MULT : 1.0;
        for (let b = 0; b < BODIES.length; b++) {
            const body = BODIES[b];
            orbitAngles[b] -= body.speed * 0.008 * helixSpeedMult * dtScale;
            const a = orbitAngles[b];
            const ox = Math.cos(a) * body.orbitR;
            const oy = Math.sin(a) * body.orbitR * Math.sin(body.inc || 0);
            const oz = Math.sin(a) * body.orbitR;
            solarBodyGroups[b].position.set(ox, oy, oz);
            // Venus (b === 2) spins retrograde (clockwise from north); all other bodies spin prograde
            const spinRate = b === 0 ? 0.0018 : (b === 2 ? -0.0012 : (0.003 + b * 0.0005));
            solarBodyMeshes[b].rotation.y += spinRate * dtScale;
        }
        if (helixEnabled) {
            updateHelixMotion(dt);
        }

        // Update all 33 moons (prograde CCW; Triton keeps its real retrograde orbit)
        for (let i = 0; i < SOLAR_SYSTEM_MOONS.length; i++) {
            const m = SOLAR_SYSTEM_MOONS[i];
            moonOrbitAngles[i] -= m.orbitSpeed * 0.16 * dtScale;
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

        // Single eased cinematic dive straight into the glowing Sun beacon when clicked from Milky Way
        if (solarEntryGlide < 1) {
            solarEntryGlide = Math.min(1, solarEntryGlide + dt * 0.56);
            const entryEase = solarEntryGlide < 0.5
                ? 4 * solarEntryGlide * solarEntryGlide * solarEntryGlide
                : 1 - Math.pow(-2 * solarEntryGlide + 2, 3) / 2;
            camera.position.z = solarEntryFromZ * Math.pow(DEFAULT_SOLAR_CAM_Z / solarEntryFromZ, entryEase);
            systemRoot.rotation.x = solarEntryFromRotX + (DEFAULT_SOLAR_TILT_X - solarEntryFromRotX) * entryEase;
            systemRoot.rotation.y = solarEntryFromRotY;
            if (solarEntryGlide >= 1) {
                camera.position.z = DEFAULT_SOLAR_CAM_Z;
                systemRoot.rotation.x = DEFAULT_SOLAR_TILT_X;
                userZoomOffset = 0;
                handRotation.x = 0;
                handRotation.y = 0;
                ambientSpinY = solarEntryFromRotY;
            }
        }

        // Seamless zoom-out transition from Solar System into the barred spiral Milky Way
        const galaxyBlend = focusedPlanetIdx >= 0
            ? 0
            : smoothstep01((camera.position.z - SOLAR_TO_GALAXY_START_Z) / (SOLAR_TO_GALAXY_END_Z - SOLAR_TO_GALAXY_START_Z));
        lastSolarGalaxyBlend = galaxyBlend;

        const starFade = 1.0 - smoothstep01((camera.position.z - 4200) / 7200);
        const skyOpacity = focusedPlanetIdx >= 0 ? 1.0 : starFade;
        if (starfield.material.uniforms.uOpacity) starfield.material.uniforms.uOpacity.value = skyOpacity;
        starfield.visible = skyOpacity > 0.01;
        deepSpaceRefs.mat.uniforms.uOpacity.value = skyOpacity;
        deepSpaceRefs.dome.visible = skyOpacity > 0.01;

        // Smoothly stream ALL 14,000 real stars backward along -HELIX_TRAVEL_DIR when Helix is active
        const targetDriftMix = (helixEnabled && galaxyBlend < 0.45) ? 1.0 : 0.0;
        helixDriftMix += (targetDriftMix - helixDriftMix) * 0.08;
        if (starfield.material.uniforms.uDriftMix) {
            starfield.material.uniforms.uDriftMix.value = helixDriftMix;
            starfield.material.uniforms.uDrift.value = helixStarDrift * 2.6;
            starfield.material.uniforms.uTravelDir.value.copy(HELIX_TRAVEL_DIR);
        }

        galaxyRefs.group.visible = galaxyBlend > 0.01;
        if (galaxyBlend > 0.01) {
            setGalaxyOpacity(galaxyBlend);
            updateSunBeaconPulse(time, galaxyBlend);
            bloomPass.strength = 0.36 + (0.25 - 0.36) * galaxyBlend;
            bloomPass.threshold = 0.78 + (0.82 - 0.78) * galaxyBlend;
            // Smoothly shift from locked on our Sun to centered on Sagittarius A* (galactic core),
            // keeping solarGroup mathematically locked at the exact center of the Sun beacon!
            const centerBlend = smoothstep01((camera.position.z - 6800) / 9200);
            galaxyRefs.group.position.set(
                -GALAXY_SUN_POS.x * (1.0 - centerBlend),
                -GALAXY_SUN_POS.y * (1.0 - centerBlend),
                -GALAXY_SUN_POS.z * (1.0 - centerBlend)
            );
            solarGroup.position.set(
                GALAXY_SUN_POS.x * centerBlend,
                GALAXY_SUN_POS.y * centerBlend,
                GALAXY_SUN_POS.z * centerBlend
            );
        } else {
            solarGroup.position.set(0, 0, 0);
            bloomPass.strength = 0.36;
            bloomPass.threshold = 0.78;
        }
        solarGroup.visible = focusedPlanetIdx >= 0 || camera.position.z < 9200;
        helixGroup.visible = helixEnabled && galaxyBlend < 0.45;

        // Gently blend tilt from elevated 3/4 Solar view to near-face-on Milky Way view
        if (solarEntryGlide >= 1) {
            const baseTiltX = DEFAULT_SOLAR_TILT_X + (GALAXY_DEFAULT_TILT_X - DEFAULT_SOLAR_TILT_X) * galaxyBlend;
            if (!isFocusActive && !helixEnabled) ambientSpinY += dt * (galaxyBlend > 0.4 ? 0.008 : 0.025);
            const rotFollow = (lastHandPos !== null || isMouseDragging) ? 0.24 : 0.18;
            systemRoot.rotation.x += ((handRotation.x + baseTiltX) - systemRoot.rotation.x) * rotFollow;
            systemRoot.rotation.y += ((handRotation.y + ambientSpinY) - systemRoot.rotation.y) * rotFollow;
        }

        // Single eased timeline for BOTH pivot glide & camera Z — silky straight-line centering
        // from overview, planet-to-planet, mid-glide, or unfocus back to the Sun.
        const targetLocalX = focusedPlanetIdx >= 0 ? solarBodyGroups[focusedPlanetIdx].position.x : 0;
        const targetLocalY = focusedPlanetIdx >= 0 ? solarBodyGroups[focusedPlanetIdx].position.y : 0;
        const targetLocalZ = focusedPlanetIdx >= 0 ? solarBodyGroups[focusedPlanetIdx].position.z : 0;

        let glideEase = 1;
        if (pivotGlide < 1) {
            pivotGlide = Math.min(1, pivotGlide + dt * 1.45);
            glideEase = pivotGlide < 0.5
                ? 4 * pivotGlide * pivotGlide * pivotGlide
                : 1 - Math.pow(-2 * pivotGlide + 2, 3) / 2;
            _renderedLocalPivot.set(
                _pivotFromLocal.x + (targetLocalX - _pivotFromLocal.x) * glideEase,
                _pivotFromLocal.y + (targetLocalY - _pivotFromLocal.y) * glideEase,
                _pivotFromLocal.z + (targetLocalZ - _pivotFromLocal.z) * glideEase
            );
        } else {
            _renderedLocalPivot.set(targetLocalX, targetLocalY, targetLocalZ);
            cameraGlideActive = false;
        }

        systemRoot.position.set(0, 0, 0);
        if (_renderedLocalPivot.x !== 0 || _renderedLocalPivot.y !== 0 || _renderedLocalPivot.z !== 0) {
            systemRoot.updateMatrixWorld();
            _pivotOffset.copy(_renderedLocalPivot).applyMatrix4(systemRoot.matrixWorld);
            systemRoot.position.set(-_pivotOffset.x, -_pivotOffset.y, -_pivotOffset.z);
        }

        // Keep Sun & Saturn world positions synced for accurate planet crescents & ring shadows
        systemRoot.updateMatrixWorld();
        solarBodyGroups[0].getWorldPosition(_sunWorldPos);
        sharedShaderUniforms.uSunWorldPos.value.copy(_sunWorldPos);
        solarPointLight.position.copy(_sunWorldPos);

        if (solarSaturnRingMat) {
            solarBodyGroups[6].getWorldPosition(_saturnWorldPos);
            solarSaturnRingMat.uniforms.uPlanetCenter.value.copy(_saturnWorldPos);
        }

        // Gently soften the Sun's outer corona when closely focused on a planet or zooming into Milky Way
        if (solarOuterCoronaMat && solarInnerCoronaMat) {
            const coronaFade = focusedPlanetIdx > 0 ? 1.0 : (1.0 - smoothstep01((camera.position.z - 1800) / 5200));
            const targetOuterOpacity = (focusedPlanetIdx > 0) ? 0.14 : coronaFade;
            const targetInnerOpacity = (focusedPlanetIdx > 0) ? 0.45 : coronaFade;
            solarOuterCoronaMat.opacity += (targetOuterOpacity - solarOuterCoronaMat.opacity) * 0.12;
            solarInnerCoronaMat.opacity += (targetInnerOpacity - solarInnerCoronaMat.opacity) * 0.12;
        }

        // Camera Z rides the exact same ease curve when gliding to/from a planet
        const view = PLANET_VIEWS[currentViewIndex];
        const { baseZ: baseCamZ, minZ: minCamZ, maxGestureZ } = getZoomRange(view);
        if (solarEntryGlide < 1) {
            // camera.position.z already driven by the logarithmic ease-in-out glide above
        } else if (cameraGlideActive && pivotGlide < 1) {
            camera.position.z = _camFromZ + (baseCamZ - _camFromZ) * glideEase;
        } else {
            const targetCamZ = gestureZoomActive
                ? Math.max(minCamZ, Math.min(maxGestureZ, maxGestureZ * Math.pow(minCamZ / maxGestureZ, Math.min(activeExpansion / 2.2, 1.0))))
                : Math.max(minCamZ, Math.min(maxGestureZ, baseCamZ + userZoomOffset));
            camera.position.z += (targetCamZ - camera.position.z) * 0.20;
        }
        camera.position.x += (0 - camera.position.x) * 0.25;
        camera.position.y += (0 - camera.position.y) * 0.25;

        if (focusedPlanetIdx >= 0) {
            const fb = BODIES[focusedPlanetIdx];
            setTitleTheme(fb.name, fb.accent, 'Focused · Drag to orbit planet · Double-click for detail view · Esc to zoom out');
        } else if (galaxyBlend > 0.52) {
            setTitleTheme('Milky Way', '#e8d4b0', 'Sagittarius A* orbit · 230 km/s · Click highlighted Sun');
        } else if (pivotGlide >= 1) {
            const solarSubtitle = helixEnabled
                ? 'Galactic Motion · 230 km/s · 60.2° tilt · 230M yr orbit'
                : 'Drag to rotate · Scroll out for Milky Way · Double-click a planet';
            setTitleTheme('Solar System', '#ffbb55', solarSubtitle);
        }
    } else if (isMilkyWayView) {
        // Dedicated Milky Way tab: gentle galactic rotation around the central bar
        systemRoot.position.set(0, 0, 0);
        galaxyRefs.group.position.set(0, 0, 0);
        solarGroup.position.copy(GALAXY_SUN_POS);
        solarGroup.visible = false;
        updateSunBeaconPulse(time, 1.0);
        ambientSpinY += dt * 0.008;
        systemRoot.rotation.x += ((handRotation.x + GALAXY_DEFAULT_TILT_X) - systemRoot.rotation.x) * 0.14;
        systemRoot.rotation.y += ((handRotation.y + ambientSpinY) - systemRoot.rotation.y) * 0.14;
        systemRoot.updateMatrixWorld();

        const view = PLANET_VIEWS[currentViewIndex];
        const { baseZ: baseCamZ, minZ: minCamZ, maxGestureZ } = getZoomRange(view);
        const targetCamZ = gestureZoomActive
            ? Math.max(minCamZ, Math.min(maxGestureZ, maxGestureZ * Math.pow(minCamZ / maxGestureZ, Math.min(activeExpansion / 2.2, 1.0))))
            : Math.max(minCamZ, Math.min(maxGestureZ, baseCamZ + userZoomOffset));
        camera.position.z += (targetCamZ - camera.position.z) * 0.20;
        camera.position.x += (0 - camera.position.x) * 0.20;
        camera.position.y += (0 - camera.position.y) * 0.20;

        // Seamlessly hand off to Solar System when zooming in — zero jump, zero dead-end
        if (camera.position.z < GALAXY_TO_SOLAR_HANDOFF_Z) {
            isMilkyWayView = false;
            isSolarSystemView = true;
            currentViewIndex = SOLAR_VIEW_IDX;
            lastSolarGalaxyBlend = 1.0;
            solarGroup.visible = true;
            orbitLinesGroup.visible = orbitsVisible;
            if (!gestureZoomActive) {
                userZoomOffset = targetCamZ - DEFAULT_SOLAR_CAM_Z;
            }
            bloomPass.strength = 0.36;
            bloomPass.threshold = 0.78;
        }
    } else {
        // Detail View: rotate smoothly around origin before updating shadow matrix
        systemRoot.position.set(0, 0, 0);
        ambientSpinY += dt * 0.06;
        systemRoot.rotation.x += ((handRotation.x + 0.14) - systemRoot.rotation.x) * 0.18;
        systemRoot.rotation.y += ((handRotation.y + ambientSpinY) - systemRoot.rotation.y) * 0.18;
        systemRoot.updateMatrixWorld();

        // Detail View: crisp directional sunlight for crescent shading
        sharedShaderUniforms.uSunWorldPos.value.copy(detailSunPos);
        solarPointLight.position.copy(detailSunPos);

        if (detailPlanetMesh) {
            const dView = PLANET_VIEWS[currentViewIndex];
            detailPlanetMesh.rotation.y += (dView && dView.kind === 2 ? -0.0012 : 0.003) * dtScale;
        }
        if (detailSaturnRingMat && detailPlanetMesh) {
            detailPlanetMesh.getWorldPosition(_saturnWorldPos);
            detailSaturnRingMat.uniforms.uPlanetCenter.value.copy(_saturnWorldPos);
        }
        for (let i = 0; i < currentDetailMoons.length; i++) {
            const m = currentDetailMoons[i];
            detailMoonAngles[i] -= m.speed * 0.008 * dtScale;
            const a = detailMoonAngles[i];
            detailMoonMeshes[i].position.set(Math.cos(a) * m.orbitR, 0, Math.sin(a) * m.orbitR);
            detailMoonMeshes[i].rotation.y += 0.006 * dtScale;
        }

        const view = PLANET_VIEWS[currentViewIndex];
        const { baseZ: baseCamZ, minZ: minCamZ, maxGestureZ } = getZoomRange(view);
        const targetCamZ = gestureZoomActive
            ? Math.max(minCamZ, Math.min(maxGestureZ, maxGestureZ * Math.pow(minCamZ / maxGestureZ, Math.min(activeExpansion / 2.2, 1.0))))
            : Math.max(minCamZ, Math.min(maxGestureZ, baseCamZ + userZoomOffset));
        camera.position.z += (targetCamZ - camera.position.z) * 0.20;
        camera.position.x += (0 - camera.position.x) * 0.20;
        camera.position.y += (0 - camera.position.y) * 0.20;
    }

    composer.render();
}

animate();
