export class PhysicsEngine {
    constructor(particleCount) {
        this.count = particleCount;

        // Physics Constants (Natural Units)
        this.M = 1.0;
        this.RS = 2.0 * this.M;

        // Disk Parameters
        this.DISK_MIN = 3.0 * this.M;
        this.DISK_MAX = 30.0 * this.M;

        // Sphere Parameters
        this.SPHERE_RAD = 35.0 * this.M;

        this.pos = new Float32Array(this.count * 3);
        this.vel = new Float32Array(this.count * 3);
        this.acc = new Float32Array(this.count * 3);

        this.initHybridSystem();
    }

    initHybridSystem() {
        const diskCount = Math.floor(this.count * 0.75); // 75% in disk

        for (let i = 0; i < this.count; i++) {
            if (i < diskCount) {
                this.initDiskParticle(i);
            } else {
                this.initSphereParticle(i);
            }
        }
    }

    initDiskParticle(i) {
        const idx = i * 3;
        // Exponential distribution for brighter core
        const r = this.DISK_MIN + Math.pow(Math.random(), 2) * (this.DISK_MAX - this.DISK_MIN);
        const theta = Math.random() * Math.PI * 2;

        // Flat disk (minimal Z variation)
        this.pos[idx] = r * Math.cos(theta);
        this.pos[idx + 1] = (Math.random() - 0.5) * 0.2;
        this.pos[idx + 2] = r * Math.sin(theta);

        // Orbital Velocity (Counter-Clockwise)
        this.calculateOrbitalVelocity(idx, r, true);
    }

    initSphereParticle(i) {
        const idx = i * 3;
        // Uniform sphere distribution
        const r = this.DISK_MIN + Math.random() * (this.SPHERE_RAD - this.DISK_MIN);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);

        this.pos[idx] = r * Math.sin(phi) * Math.cos(theta);
        this.pos[idx + 1] = r * Math.sin(phi) * Math.sin(theta);
        this.pos[idx + 2] = r * Math.cos(phi);

        // Orbital Velocity (Random inclination)
        this.calculateOrbitalVelocity(idx, r, false);
    }

    calculateOrbitalVelocity(idx, r, isDisk) {
        // Paczyński-Wiita Velocity Magnitude
        const denom = r - this.RS;
        const accMag = this.M / (denom * denom);
        const vMag = Math.sqrt(r * accMag);

        if (isDisk) {
            // Simple tangent for flat disk
            const tx = -this.pos[idx + 2];
            const tz = this.pos[idx];
            const len = Math.sqrt(tx * tx + tz * tz);
            this.vel[idx] = (tx / len) * vMag;
            this.vel[idx + 1] = 0;
            this.vel[idx + 2] = (tz / len) * vMag;
        } else {
            // Random stable orbit for sphere
            // Cross position with random vector
            let rx = Math.random(); let ry = Math.random(); let rz = Math.random();
            let vx = this.pos[idx + 1] * rz - this.pos[idx + 2] * ry;
            let vy = this.pos[idx + 2] * rx - this.pos[idx] * rz;
            let vz = this.pos[idx] * ry - this.pos[idx + 1] * rx;
            const len = Math.sqrt(vx * vx + vy * vy + vz * vz);

            this.vel[idx] = (vx / len) * vMag;
            this.vel[idx + 1] = (vy / len) * vMag;
            this.vel[idx + 2] = (vz / len) * vMag;
        }

        // Zero acceleration init
        this.acc[idx] = 0; this.acc[idx + 1] = 0; this.acc[idx + 2] = 0;
    }

    step(dt) {
        const halfDt = dt * 0.5;
        // Velocity Verlet
        for (let i = 0; i < this.count * 3; i++) this.vel[i] += this.acc[i] * halfDt;
        for (let i = 0; i < this.count * 3; i++) this.pos[i] += this.vel[i] * dt;

        for (let i = 0; i < this.count; i++) {
            const idx = i * 3;
            const rSq = this.pos[idx] ** 2 + this.pos[idx + 1] ** 2 + this.pos[idx + 2] ** 2;
            const r = Math.sqrt(rSq);

            // Respawn Check
            if (r < this.RS + 0.1 || r > this.SPHERE_RAD * 1.5) {
                // Determine if it was a disk or sphere particle based on index
                // (Simplified: random respawn type)
                if (Math.random() > 0.25) this.initDiskParticle(i);
                else this.initSphereParticle(i);

                this.acc[idx] = 0; this.acc[idx + 1] = 0; this.acc[idx + 2] = 0;
                continue;
            }

            // Force Calculation
            const denom = r - this.RS;
            const force = -this.M / (denom * denom);
            this.acc[idx] = (this.pos[idx] / r) * force;
            this.acc[idx + 1] = (this.pos[idx + 1] / r) * force;
            this.acc[idx + 2] = (this.pos[idx + 2] / r) * force;
        }

        for (let i = 0; i < this.count * 3; i++) this.vel[i] += this.acc[i] * halfDt;
    }
}