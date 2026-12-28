import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { K7MeshGroupId } from '../services/trefilaK7Service';

interface TrefilaK7Viewer3DProps {
    explodeFactor: number; // 0 = montado, 1 = totalmente explodido
    selectedGroup: K7MeshGroupId | null;
    lowStockGroups: Set<K7MeshGroupId>;
    onSelectGroup: (group: K7MeshGroupId) => void;
    cameraPresetTrigger?: { view: 'iso' | 'front' | 'side' | 'top'; seq: number };
}

interface ExplodablePart {
    object: THREE.Object3D;
    groupId: K7MeshGroupId;
    basePos: THREE.Vector3;
    explodeOffset: THREE.Vector3;
    meshes: THREE.Mesh[];
}

const TrefilaK7Viewer3D: React.FC<TrefilaK7Viewer3DProps> = ({
    explodeFactor,
    selectedGroup,
    lowStockGroups,
    onSelectGroup,
    cameraPresetTrigger,
}) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const explodeTargetRef = useRef(explodeFactor);
    const explodeCurrentRef = useRef(explodeFactor);
    const selectedGroupRef = useRef<K7MeshGroupId | null>(selectedGroup);
    const lowStockRef = useRef<Set<K7MeshGroupId>>(lowStockGroups);
    const onSelectRef = useRef(onSelectGroup);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);

    explodeTargetRef.current = explodeFactor;
    selectedGroupRef.current = selectedGroup;
    lowStockRef.current = lowStockGroups;
    onSelectRef.current = onSelectGroup;

    useEffect(() => {
        if (!cameraPresetTrigger || !cameraRef.current || !controlsRef.current) return;
        const cam = cameraRef.current;
        const ctrl = controlsRef.current;
        ctrl.target.set(0, 0, 0);
        if (cameraPresetTrigger.view === 'front') cam.position.set(0, 0.4, 7.2);
        else if (cameraPresetTrigger.view === 'side') cam.position.set(7.5, 0.8, 0.1);
        else if (cameraPresetTrigger.view === 'top') cam.position.set(0, 7.8, 0.5);
        else cam.position.set(5.4, 3.2, 5.6);
        ctrl.update();
    }, [cameraPresetTrigger]);

    useEffect(() => {
        const container = mountRef.current;
        if (!container) return;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#0b1322');

        const width = container.clientWidth || 640;
        const height = container.clientHeight || 440;
        const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
        camera.position.set(5.4, 3.2, 5.6);
        cameraRef.current = camera;

        const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.shadowMap.enabled = true;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.07;
        controls.minDistance = 2.8;
        controls.maxDistance = 16;
        controlsRef.current = controls;

        // Iluminação industrial de estúdio
        const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.9);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
        keyLight.position.set(6, 9, 7);
        keyLight.castShadow = true;
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.7);
        fillLight.position.set(-7, 4, -5);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xfbbf24, 0.45);
        rimLight.position.set(0, -5, 6);
        scene.add(rimLight);

        // Grade sutil no piso
        const grid = new THREE.GridHelper(16, 24, 0x334155, 0x1e293b);
        grid.position.y = -2.05;
        scene.add(grid);

        // Materiais base
        const makeMat = (color: number, metalness: number, roughness: number) =>
            new THREE.MeshStandardMaterial({ color, metalness, roughness });

        const parts: ExplodablePart[] = [];
        const interactiveMeshes: THREE.Mesh[] = [];

        const registerPart = (
            object: THREE.Object3D,
            groupId: K7MeshGroupId,
            explodeOffset: THREE.Vector3
        ) => {
            const meshes: THREE.Mesh[] = [];
            object.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                    const m = child as THREE.Mesh;
                    m.userData.groupId = groupId;
                    // Clona material para permitir destaque individual por grupo
                    if (Array.isArray(m.material)) {
                        m.material = m.material.map((mat) => mat.clone());
                    } else if (m.material) {
                        m.material = m.material.clone();
                    }
                    m.userData.baseEmissive = new THREE.Color(0x000000);
                    meshes.push(m);
                    interactiveMeshes.push(m);
                }
            });
            scene.add(object);
            parts.push({
                object,
                groupId,
                basePos: object.position.clone(),
                explodeOffset,
                meshes,
            });
        };

        // 1. CARCAÇA PRINCIPAL ATOMAT MODELO M (Base azul + barras transversais azuis)
        const carcacaGroup = new THREE.Group();
        const atomatBlue = makeMat(0x4b93c9, 0.35, 0.38);
        // Base inferior com sapatas
        const basePlate = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.28, 2.0), atomatBlue);
        basePlate.position.set(0, -1.62, 0);
        carcacaGroup.add(basePlate);
        [-1.45, 1.45].forEach((x) => {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.45, 1.75), atomatBlue);
            leg.position.set(x, -1.32, 0);
            carcacaGroup.add(leg);
        });
        // Barra superior e barra frontal azuis (iguais à foto do Atomat M)
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.24, 0.34), atomatBlue);
        topBar.position.set(0, 1.48, 0.15);
        carcacaGroup.add(topBar);
        const frontBar = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.22, 0.26), atomatBlue);
        frontBar.position.set(0, -0.15, 1.18);
        carcacaGroup.add(frontBar);
        registerPart(carcacaGroup, 'carcaca', new THREE.Vector3(0, -0.75, 0));

        // 2. FLANGES / ANÉIS LATERAIS DE AÇO INOX (Esquerdo e Direito)
        [-1.38, 1.38].forEach((xSide) => {
            const flangeGroup = new THREE.Group();
            const steelMat = makeMat(0xcbd5e1, 0.85, 0.25);
            const outerRing = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 0.34, 48), steelMat);
            outerRing.rotation.z = Math.PI / 2;
            flangeGroup.add(outerRing);
            // Núcleo escuro interno do tambor
            const darkCore = new THREE.Mesh(
                new THREE.CylinderGeometry(1.22, 1.22, 0.36, 36),
                makeMat(0x1e293b, 0.5, 0.55)
            );
            darkCore.rotation.z = Math.PI / 2;
            flangeGroup.add(darkCore);
            flangeGroup.position.set(xSide, 0, 0);
            registerPart(flangeGroup, 'flanges', new THREE.Vector3(xSide > 0 ? 1.55 : -1.55, 0, 0));
        });

        // 3. CONJUNTOS DE 3 ROLOS A 120° (Anéis de Metal Duro, Blocos, Eixos, Rolamentos, Espaçadores, Vedações)
        const angles = [Math.PI / 2, Math.PI / 2 + (2 * Math.PI) / 3, Math.PI / 2 + (4 * Math.PI) / 3];
        angles.forEach((ang) => {
            const dirY = Math.sin(ang);
            const dirZ = Math.cos(ang);
            const radialVec = new THREE.Vector3(0, dirY, dirZ);

            // 3a. Anel / Disco Laminador de Metal Duro
            const anelGroup = new THREE.Group();
            const carbideMat = makeMat(0x94a3b8, 0.92, 0.16);
            const ringDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.22, 40), carbideMat);
            ringDisc.rotation.z = Math.PI / 2;
            anelGroup.add(ringDisc);
            // Canal de laminação (sulco central no anel)
            const groove = new THREE.Mesh(
                new THREE.TorusGeometry(0.455, 0.035, 12, 36),
                makeMat(0x334155, 0.8, 0.3)
            );
            groove.rotation.y = Math.PI / 2;
            anelGroup.add(groove);
            anelGroup.position.set(0, dirY * 0.52, dirZ * 0.52);
            registerPart(anelGroup, 'aneis', radialVec.clone().multiplyScalar(0.75));

            // 3b. Eixo / Pino Central do Rolo
            const eixoGroup = new THREE.Group();
            const shaft = new THREE.Mesh(
                new THREE.CylinderGeometry(0.14, 0.14, 0.95, 24),
                makeMat(0xe2e8f0, 0.9, 0.15)
            );
            shaft.rotation.z = Math.PI / 2;
            eixoGroup.add(shaft);
            eixoGroup.position.set(0, dirY * 0.52, dirZ * 0.52);
            registerPart(eixoGroup, 'eixos', radialVec.clone().multiplyScalar(1.35).add(new THREE.Vector3(0.45, 0, 0)));

            // 3c. Par de Rolamentos por eixo
            [-0.24, 0.24].forEach((xOff) => {
                const rolGroup = new THREE.Group();
                const bearing = new THREE.Mesh(
                    new THREE.TorusGeometry(0.21, 0.065, 14, 28),
                    makeMat(0xd97706, 0.85, 0.25)
                );
                bearing.rotation.y = Math.PI / 2;
                rolGroup.add(bearing);
                rolGroup.position.set(xOff, dirY * 0.52, dirZ * 0.52);
                registerPart(
                    rolGroup,
                    'rolamentos',
                    radialVec.clone().multiplyScalar(1.15).add(new THREE.Vector3(xOff > 0 ? 0.65 : -0.65, 0, 0))
                );
            });

            // 3d. Buchas Espaçadoras / Calços
            [-0.36, 0.36].forEach((xOff) => {
                const espGroup = new THREE.Group();
                const spacer = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.21, 0.21, 0.07, 24),
                    makeMat(0xfbbf24, 0.8, 0.28)
                );
                spacer.rotation.z = Math.PI / 2;
                espGroup.add(spacer);
                espGroup.position.set(xOff, dirY * 0.52, dirZ * 0.52);
                registerPart(
                    espGroup,
                    'espacadores',
                    radialVec.clone().multiplyScalar(1.25).add(new THREE.Vector3(xOff > 0 ? 0.95 : -0.95, 0, 0))
                );
            });

            // 3e. Retentores / O-Rings de Vedação
            [-0.43, 0.43].forEach((xOff) => {
                const vedGroup = new THREE.Group();
                const oring = new THREE.Mesh(
                    new THREE.TorusGeometry(0.19, 0.03, 10, 24),
                    makeMat(0x111827, 0.1, 0.85)
                );
                oring.rotation.y = Math.PI / 2;
                vedGroup.add(oring);
                vedGroup.position.set(xOff, dirY * 0.52, dirZ * 0.52);
                registerPart(
                    vedGroup,
                    'vedacoes',
                    radialVec.clone().multiplyScalar(1.4).add(new THREE.Vector3(xOff > 0 ? 1.15 : -1.15, 0, 0))
                );
            });

            // 3f. Bloco Porta-Rolo
            const blocoGroup = new THREE.Group();
            const blockMesh = new THREE.Mesh(
                new THREE.BoxGeometry(0.86, 0.44, 0.44),
                makeMat(0x475569, 0.7, 0.35)
            );
            blocoGroup.add(blockMesh);
            blocoGroup.position.set(0, dirY * 0.96, dirZ * 0.96);
            blocoGroup.rotation.x = -ang;
            registerPart(blocoGroup, 'blocos', radialVec.clone().multiplyScalar(1.75));
        });

        // 4. INDICADORES DIGITAIS LATERAIS + MANÍPULOS DE AJUSTE (Esquerdo e Direito)
        [-2.02, 2.02].forEach((xSide) => {
            const indGroup = new THREE.Group();
            const housing = new THREE.Mesh(
                new THREE.BoxGeometry(0.62, 0.52, 0.72),
                makeMat(0x1e293b, 0.55, 0.4)
            );
            indGroup.add(housing);
            // Visor digital vermelho/laranja
            const screen = new THREE.Mesh(
                new THREE.BoxGeometry(0.42, 0.14, 0.05),
                makeMat(0xef4444, 0.1, 0.2)
            );
            screen.position.set(0, 0.12, 0.36);
            indGroup.add(screen);
            // Pino de regulagem lateral
            const knob = new THREE.Mesh(
                new THREE.CylinderGeometry(0.09, 0.09, 0.42, 18),
                makeMat(0xcbd5e1, 0.9, 0.2)
            );
            knob.rotation.z = Math.PI / 2;
            knob.position.set(xSide > 0 ? 0.42 : -0.42, -0.08, 0.12);
            indGroup.add(knob);
            indGroup.position.set(xSide, 0.48, 0.12);
            registerPart(indGroup, 'indicadores', new THREE.Vector3(xSide > 0 ? 2.15 : -2.15, 0.45, 0.3));
        });

        // 5. MANGUEIRAS TRANÇADAS DE REFRIGERAÇÃO (Frente)
        const hoseGroup = new THREE.Group();
        const hoseMat = makeMat(0x9ca3af, 0.85, 0.32);
        [-0.85, -0.35, 0.15, 0.65].forEach((xPos) => {
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(xPos, -0.15, 1.24),
                new THREE.Vector3(xPos + 0.08, -0.78, 1.48),
                new THREE.Vector3(xPos - 0.05, -1.32, 1.15),
            ]);
            const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.045, 10, false), hoseMat);
            hoseGroup.add(tube);
        });
        registerPart(hoseGroup, 'mangueiras', new THREE.Vector3(0, -0.35, 1.75));

        // 6. OLHAL DE IÇAMENTO SUPERIOR & PARAFUSOS ALLEN
        const boltGroup = new THREE.Group();
        const chromeMat = makeMat(0xe2e8f0, 0.92, 0.18);
        const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.065, 14, 28), chromeMat);
        eyeRing.position.set(0, 1.92, 0.15);
        boltGroup.add(eyeRing);
        const eyeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.24, 16), chromeMat);
        eyeStem.position.set(0, 1.66, 0.15);
        boltGroup.add(eyeStem);
        // Parafusos da base
        [-1.65, 1.65].forEach((bx) => {
            [-0.7, 0.7].forEach((bz) => {
                const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 6), chromeMat);
                bolt.position.set(bx, -1.42, bz);
                boltGroup.add(bolt);
            });
        });
        registerPart(boltGroup, 'parafusos', new THREE.Vector3(0, 1.35, 0));

        // FIO DE AÇO PASSANDO NO CENTRO (referência visual do processo de laminação)
        const wireMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0284c7,
            emissiveIntensity: 0.45,
            metalness: 0.9,
            roughness: 0.2,
        });
        const wireMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 6.4, 16), wireMat);
        wireMesh.rotation.z = Math.PI / 2;
        scene.add(wireMesh);

        // Raycaster para clique direto nas peças 3D
        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        let pointerDownPos = { x: 0, y: 0 };

        const onPointerDown = (e: PointerEvent) => {
            pointerDownPos = { x: e.clientX, y: e.clientY };
        };

        const onPointerUp = (e: PointerEvent) => {
            const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
            if (dist > 6) return; // foi arrasto de rotação, não clique
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(pointer, camera);
            const hits = raycaster.intersectObjects(interactiveMeshes, false);
            if (hits.length > 0) {
                const gid = hits[0].object.userData.groupId as K7MeshGroupId | undefined;
                if (gid) onSelectRef.current(gid);
            }
        };

        renderer.domElement.addEventListener('pointerdown', onPointerDown);
        renderer.domElement.addEventListener('pointerup', onPointerUp);

        const onResize = () => {
            if (!container) return;
            const w = container.clientWidth || 640;
            const h = container.clientHeight || 440;
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
        };
        window.addEventListener('resize', onResize);

        let rafId = 0;
        const clock = new THREE.Clock();

        const animate = () => {
            rafId = requestAnimationFrame(animate);
            const t = clock.getElapsedTime();

            // Suaviza transição Montado <-> Explodido
            explodeCurrentRef.current += (explodeTargetRef.current - explodeCurrentRef.current) * 0.12;
            const f = explodeCurrentRef.current;

            const sel = selectedGroupRef.current;
            const lowSet = lowStockRef.current;
            const pulse = (Math.sin(t * 5) + 1) * 0.5;

            for (const p of parts) {
                p.object.position.copy(p.basePos).addScaledVector(p.explodeOffset, f);
                const isSelected = sel === p.groupId;
                const isLow = lowSet.has(p.groupId);

                for (const m of p.meshes) {
                    const mat = m.material as THREE.MeshStandardMaterial;
                    if (!mat || !mat.emissive) continue;
                    if (isSelected) {
                        mat.emissive.setHex(0x0ea5e9);
                        mat.emissiveIntensity = 0.55 + pulse * 0.25;
                    } else if (isLow) {
                        mat.emissive.setHex(0xef4444);
                        mat.emissiveIntensity = 0.15 + pulse * 0.4;
                    } else {
                        mat.emissive.setHex(0x000000);
                        mat.emissiveIntensity = 0;
                    }
                }
            }

            controls.update();
            renderer.render(scene, camera);
        };
        animate();

        return () => {
            cancelAnimationFrame(rafId);
            window.removeEventListener('resize', onResize);
            renderer.domElement.removeEventListener('pointerdown', onPointerDown);
            renderer.domElement.removeEventListener('pointerup', onPointerUp);
            controls.dispose();
            renderer.dispose();
        };
    }, []);

    return (
        <div className="relative w-full h-full min-h-[380px] rounded-xl overflow-hidden bg-[#0b1322] border border-slate-700">
            <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
            <div className="pointer-events-none absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[10px] font-bold text-slate-300/90">
                <span className="px-2 py-0.5 rounded bg-slate-950/70 border border-white/10">
                    🖱️ Arraste: Girar 360° • Scroll: Zoom • Clique: Selecionar Peça
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-950/70 border border-white/10 text-cyan-300">
                    Atomat Modelo M (3 Rolos 120°)
                </span>
            </div>
        </div>
    );
};

export default TrefilaK7Viewer3D;
