import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { PhysicsEngine } from './PhysicsEngine.js';
import { PlanetSystem } from "./PlanetSystem.js";

const PARTICLE_COUNT = 200000;
const PHYSICS_DT = 1 / 120;
const MAX_FRAME_TIME = 0.1;

// --- 1. LENSING POST-PROCESS SHADER ---
// This distorts the entire rendered image (disk + stars)
const LensingShader = {
    name: 'LensingShader',
    uniforms: {
        'tDiffuse': { value: null },
        'uResolution': { value: new THREE.Vector2() },
        'uBHPositionScreen': { value: new THREE.Vector2(0.5, 0.5) },
        'uRs': { value: 0.0 },
        'uDist': { value: 10.0 }
    },
    vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uResolution;
        uniform vec2 uBHPositionScreen;
        uniform float uRs; // This is the Schwarzschild radius in World Space
        uniform float uDist;
        varying vec2 vUv;

        #define M 1.0
        
        void main() {
            vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
            vec2 uv = vUv;
            
            vec2 dir = (uv - uBHPositionScreen) * aspect;
            float dist = length(dir);
            
            // Calculate Impact Parameter 'b'
            float b = dist * uDist; 

            // 1. TWEAK: Reduce Shadow Size closer to Event Horizon (2.0 to 3.0 range)
            // The shadow is physically ~5.2M, but for visualization, if it covers the 
            // ring too much, we reduce it slightly to let the light bend around.
            float shadowRad = (5.0 * M) / uDist;

            vec4 color = vec4(0.0);

            if (dist < shadowRad) {
                color = vec4(0.0, 0.0, 0.0, 1.0);
            } else {
                // Einstein Deflection: alpha = 4M / b
                float alpha = (4.0 * M) / b;
                
                // 2. TWEAK: Increase the Lensing Strength
                // Old value 0.02 was too weak. Try 0.05 or 0.08 to pull the ring out.
                float shift = alpha * 0.08 / dist; 
                
                vec2 warpDir = normalize(dir);
                vec2 newUv = uv - (warpDir * shift * (1.0/aspect));

                color = texture2D(tDiffuse, newUv);
            }
            
            gl_FragColor = color;
        }
    `
};

// --- 2. PARTICLE SHADERS (Doppler) ---
const particleVertexShader = `
    attribute vec3 velocity;
    varying float vDoppler;
    varying float vRedshift;
    uniform float Rs;

    void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = 2.0 * (15.0 / -mvPosition.z); 

        float r = length(position);
        vRedshift = clamp(sqrt(1.0 - (Rs / r)), 0.0, 1.0);

        vec3 viewVel = (viewMatrix * vec4(velocity, 0.0)).xyz;
        vDoppler = viewVel.z * 1.5; 
    }
`;

const particleFragmentShader = `
    varying float vDoppler;
    varying float vRedshift;
    void main() {
        vec3 baseColor = vec3(0.5, 0.35, 0.15); 
        vec3 color = baseColor;
        
        // 1. BEAMING CONTRAST
        // Changed 1.0 back to 3.5. 
        // 1.0 is too weak; it makes the dark side only slightly dimmer.
        // 3.5 makes the dark side almost invisible and the bright side intense.
        float beaming = exp(vDoppler * 3.0);
        
        beaming = clamp(beaming, 0.0, 10.0); // Allow it to get very bright

        if (vDoppler > 0.0) {
            color = mix(baseColor, vec3(0.6, 0.8, 1.0), vDoppler * 0.8);
        } else {
            color = mix(baseColor, vec3(0.8, 0.1, 0.0), -vDoppler * 0.8);
        }
        
        color *= smoothstep(0.0, 0.5, vRedshift);
        
        // 2. GLOW SHAPE
        float dist = length(gl_PointCoord - 0.5);
        if (dist > 0.5) discard;
        
        // REVERTED to 1.0: This ensures the edges fade to transparent (0.0).
        // Using 3.5 made the edges solid blocks, which ruins the blending.
        float glow = 1.0 - (dist * 2.0);
        glow = pow(glow, 2.0); 

        // 3. BRIGHTNESS CONTROL
        // Instead of changing 'glow', we increase this number.
        // I raised it from 0.05 to 0.15. 
        // This makes particles 3x brighter without ruining the dark/light ratio.
        float finalAlpha = 0.9 * glow * beaming; 
        
        gl_FragColor = vec4(color, finalAlpha); 
    }
`;


// --- INIT ---
// --- INIT ---
const canvas = document.querySelector('#glCanvas');
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance" });
renderer.setSize(window.innerWidth, window.innerHeight);
// Important: Enable autoClear = false so we can stack the scenes
renderer.autoClear = false;


// 1. FOREGROUND SCENE (Black Hole & Planet)
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 5, 30);


// 2. BACKGROUND SCENE (Static Stars)
const sceneBG = new THREE.Scene();
const cameraBG = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
// cameraBG does not need a position set, it stays at 0,0,0




// Background Stars
// Background Stars
function createStarfield() {
    const starCount = 5000;
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
        // We push the stars far away (radius 400) to act as a sphere
        const vec = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(400);
        starPos[i * 3] = vec.x; starPos[i * 3 + 1] = vec.y; starPos[i * 3 + 2] = vec.z;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: 0x888888, size: 1.2, sizeAttenuation: false });

    // ADD TO sceneBG, NOT scene
    sceneBG.add(new THREE.Points(starGeo, starMat));
}
createStarfield();


// Controls
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05; // Low friction for smoothness
controls.enableZoom = true;
controls.zoomSpeed = 0.5;      // Reduced speed for better control
controls.enablePan = false;    // Disable panning to keep BH centered
controls.minDistance = 6.0;    // Don't let user zoom inside the event horizon
controls.maxDistance = 60.0;   // Don't let user zoom out too far


// Physics & Particles
const physics = new PhysicsEngine(PARTICLE_COUNT);
const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.BufferAttribute(physics.pos, 3));
geometry.setAttribute('velocity', new THREE.BufferAttribute(physics.vel, 3));

const material = new THREE.ShaderMaterial({
    uniforms: { Rs: { value: physics.RS } },
    vertexShader: particleVertexShader,
    fragmentShader: particleFragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
});
scene.add(new THREE.Points(geometry, material));

// --- COMPOSER CHAIN ---
const composer = new EffectComposer(renderer);

// PASS 1: Render the Static Stars (Background)
const bgPass = new RenderPass(sceneBG, cameraBG);
bgPass.clear = true;       // Clear the screen before drawing stars
bgPass.clearDepth = true;  // Clear depth so stars are always behind
composer.addPass(bgPass);

// PASS 2: Render the Black Hole (Foreground)
const renderPass = new RenderPass(scene, camera);
renderPass.clear = false;      // DON'T clear the stars we just drew
renderPass.clearDepth = true;  // Clear depth so BH doesn't clip with stars
composer.addPass(renderPass);

// PASS 3: Lensing (Applies only to what has been rendered so far)
const lensingPass = new ShaderPass(LensingShader);
lensingPass.uniforms['uResolution'].value.set(window.innerWidth, window.innerHeight);
lensingPass.uniforms['uRs'].value = physics.RS;
composer.addPass(lensingPass);

// PASS 4: Bloom
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 1.5, 0.4, 0.85);
bloomPass.threshold = 0.0;
bloomPass.strength = 0.6;
bloomPass.radius = 0.5;
composer.addPass(bloomPass);


const planet = new PlanetSystem(scene, physics.M);
// --- MAIN LOOP ---
let accumulator = 0;
let lastTime = performance.now();

function animate(time) {
    requestAnimationFrame(animate);
    const frameTime = (time - lastTime) / 500;
    lastTime = time;
    accumulator += Math.min(frameTime, MAX_FRAME_TIME) * 0.5;

    // --- ADD THIS: SYNC BACKGROUND ---
    // Make the background camera copy the rotation of the main camera
    cameraBG.quaternion.copy(camera.quaternion);

    while (accumulator >= PHYSICS_DT) {
        physics.step(PHYSICS_DT);
        planet.update(PHYSICS_DT);
        accumulator -= PHYSICS_DT;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.velocity.needsUpdate = true;

    // --- DELETE THIS OLD CODE ---
    /* const rotSpeed = 0.1 * frameTime;
    const x = camera.position.x;
    const z = camera.position.z;
    camera.position.x = x * Math.cos(rotSpeed) - z * Math.sin(rotSpeed);
    camera.position.z = x * Math.sin(rotSpeed) + z * Math.cos(rotSpeed);
    camera.lookAt(0, 0, 0); 
    */

    // --- ADD THIS INSTEAD ---
    controls.update();
    // -----------------------

    // Update Lensing Shader Uniforms
    const bhPos = new THREE.Vector3(0, 0, 0);
    bhPos.project(camera);

    // ... rest of your uniform updates ...
    lensingPass.uniforms['uBHPositionScreen'].value.set(
        (bhPos.x + 1) * 0.5,
        (bhPos.y + 1) * 0.5
    );
    // This will now automatically react to your mouse zoom
    lensingPass.uniforms['uDist'].value = camera.position.length();

    composer.render();
}

animate(performance.now());

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    lensingPass.uniforms['uResolution'].value.set(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
});