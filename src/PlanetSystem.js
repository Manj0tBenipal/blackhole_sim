import * as THREE from 'three';
export class PlanetSystem {
    constructor(scene, blackHoleMass) {
        this.count = 20000;
        this.M = blackHoleMass;

        // Planet Settings
        this.startPos = new THREE.Vector3(25, 2, 0); // Start distance (r=25)
        this.radius = 2.0; // Size of the planet

        // Memory
        this.pos = new Float32Array(this.count * 3);
        this.vel = new Float32Array(this.count * 3);
        this.colors = new Float32Array(this.count * 3);

        // Initialize
        const centerVel = this.getOrbitalVelocity(this.startPos);

        for (let i = 0; i < this.count; i++) {
            const idx = i * 3;

            // 1. Position: Sphere distribution
            const r = Math.cbrt(Math.random()) * this.radius; // Uniform sphere
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);

            const lx = r * Math.sin(phi) * Math.cos(theta);
            const ly = r * Math.sin(phi) * Math.sin(theta);
            const lz = r * Math.cos(phi);

            this.pos[idx] = this.startPos.x + lx;
            this.pos[idx + 1] = this.startPos.y + ly;
            this.pos[idx + 2] = this.startPos.z + lz;

            // 2. Velocity: All start with the Planet's orbital velocity
            // This ensures they stick together initially, then shear apart due to tidal forces
            this.vel[idx] = centerVel.x;
            this.vel[idx + 1] = centerVel.y;
            this.vel[idx + 2] = centerVel.z;

            // 3. Color: Earth-like (Water, Land, Clouds)
            const type = Math.random();
            if (type > 0.5) { // Ocean (Blue)
                this.colors[idx] = 0.0; this.colors[idx + 1] = 0.4; this.colors[idx + 2] = 0.8;
            } else if (type > 0.2) { // Land (Green/Brown)
                this.colors[idx] = 0.1; this.colors[idx + 1] = 0.6; this.colors[idx + 2] = 0.2;
            } else { // Clouds (White)
                this.colors[idx] = 0.9; this.colors[idx + 1] = 0.9; this.colors[idx + 2] = 1.0;
            }
        }

        // Three.js Setup
        this.geometry = new THREE.BufferGeometry();
        this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

        this.material = new THREE.PointsMaterial({
            size: 0.1, // Small particles for solid look
            vertexColors: true,
            blending: THREE.AdditiveBlending // Solid blending (not glowing)
        });

        this.mesh = new THREE.Points(this.geometry, this.material);
        scene.add(this.mesh);
    }

    getOrbitalVelocity(pos) {
        const r = pos.length();
        // Circular orbit velocity v = sqrt(M/r)
        // We add a tiny bit of inward velocity to make it spiral slowly
        const vMag = Math.sqrt(this.M / r);

        // Tangent vector (assuming mostly X-Z plane orbit)
        const v = new THREE.Vector3(-pos.z, 0, pos.x).normalize().multiplyScalar(vMag);
        return v;
    }

    update(dt) {
        for (let i = 0; i < this.count; i++) {
            const idx = i * 3;
            const x = this.pos[idx];
            const y = this.pos[idx + 1];
            const z = this.pos[idx + 2];

            // Gravity Calculation
            const rSq = x * x + y * y + z * z;
            const r = Math.sqrt(rSq);

            // Destroy if too close (Singularity)
            if (r < 2.5) continue;

            // Newton Gravity F = -M/r^2
            const force = -this.M / rSq;

            // Accel
            const ax = (x / r) * force;
            const ay = (y / r) * force;
            const az = (z / r) * force;

            // Symplectic Euler Integration
            this.vel[idx] += ax * dt;
            this.vel[idx + 1] += ay * dt;
            this.vel[idx + 2] += az * dt;

            this.pos[idx] += this.vel[idx] * dt;
            this.pos[idx + 1] += this.vel[idx + 1] * dt;
            this.pos[idx + 2] += this.vel[idx + 2] * dt;
        }
        this.geometry.attributes.position.needsUpdate = true;
    }
}