import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { K7MeshGroupId } from '../services/trefilaK7Service';

interface TrefilaK7Viewer3DProps {
    explodeFactor: number; // 0 = montado, 1 = totalmente explodido (Fig. 10)
    rollClosure?: number; // 0 = rolos abertos (Fig. 13), 1 = rolos fechados (Fig. 14)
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
    radialDir?: THREE.Vector3; // para simular abertura/fechamento dos rolos (Fig. 13/14)
    meshes: THREE.Mesh[];
}

const TrefilaK7Viewer3D: React.FC<TrefilaK7Viewer3DProps> = ({
    explodeFactor,
    rollClosure = 0.5,
    selectedGroup,
    lowStockGroups,
    onSelectGroup,
    cameraPresetTrigger,
}) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const explodeTargetRef = useRef(explodeFactor);
    const explodeCurrentRef = useRef(explodeFactor);
    const rollClosureTargetRef = useRef(rollClosure);
    const rollClosureCurrentRef = useRef(rollClosure);
    const selectedGroupRef = useRef<K7MeshGroupId | null>(selectedGroup);
    const lowStockRef = useRef<Set<K7MeshGroupId>>(lowStockGroups);
    const onSelectRef = useRef(onSelectGroup);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);

    explodeTargetRef.current = explodeFactor;
    rollClosureTargetRef.current = rollClosure;
    selectedGroupRef.current = selectedGroup;
    lowStockRef.current = lowStockGroups;
    onSelectRef.current = onSelectGroup;

    useEffect(() => {
        if (!cameraPresetTrigger || !cameraRef.current || !controlsRef.current) return;
        const cam = cameraRef.current;
        const ctrl = controlsRef.current;
        ctrl.target.set(0, 0, 0);
        if (cameraPresetTrigger.view === 'front') cam.position.set(0, 0.35, 8.2);
        else if (cameraPresetTrigger.view === 'side') cam.position.set(8.6, 0.4, 0.1);
        else if (cameraPresetTrigger.view === 'top') cam.position.set(0, 8.8, 0.4);
        else cam.position.set(6.2, 3.6, 6.6);
        ctrl.update();
    }, [cameraPresetTrigger]);

    useEffect(() => {
        const container = mountRef.current;
        if (!container) return;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#09111f');

        const width = Math.max(container.clientWidth, 320);
        const height = Math.max(container.clientHeight, 320);
        const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
        camera.position.set(5.6, 3.0, 5.8);
        camera.lookAt(0, 0, 0);
        cameraRef.current = camera;

        const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height, false);
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        renderer.domElement.style.display = 'block';
        renderer.shadowMap.enabled = true;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.22;
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.set(0, 0, 0);
        controls.enableDamping = true;
        controls.dampingFactor = 0.07;
        controls.minDistance = 3.2;
        controls.maxDistance = 18;
        controls.update();
        controlsRef.current = controls;

        // Iluminação industrial de estúdio
        scene.add(new THREE.AmbientLight(0xffffff, 0.55));
        scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.95));

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.55);
        keyLight.position.set(7, 10, 8);
        keyLight.castShadow = true;
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.72);
        fillLight.position.set(-8, 4, -6);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xfbbf24, 0.45);
        rimLight.position.set(0, -5, 7);
        scene.add(rimLight);

        // Grade sutil no piso
        const grid = new THREE.GridHelper(18, 28, 0x334155, 0x1e293b);
        grid.position.y = -2.18;
        scene.add(grid);

        const makeMat = (color: number, metalness: number, roughness: number) =>
            new THREE.MeshStandardMaterial({ color, metalness, roughness });

        const parts: ExplodablePart[] = [];
        const interactiveMeshes: THREE.Mesh[] = [];

        const registerPart = (
            object: THREE.Object3D,
            groupId: K7MeshGroupId,
            explodeOffset: THREE.Vector3,
            radialDir?: THREE.Vector3
        ) => {
            const meshes: THREE.Mesh[] = [];
            object.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                    const m = child as THREE.Mesh;
                    m.userData.groupId = groupId;
                    if (Array.isArray(m.material)) {
                        m.material = m.material.map((mat) => mat.clone());
                    } else if (m.material) {
                        m.material = m.material.clone();
                    }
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
                radialDir,
                meshes,
            });
        };

        // =========================================================================
        // 1. ITEM 7 — BASE SOLDADA (150mm) + BARRAS TIRANTES + OLHAL M12 + 4x M20
        // =========================================================================
        const baseGroup = new THREE.Group();
        const masieroBlueSteel = makeMat(0x2d6a8e, 0.45, 0.42);
        const chromeMat = makeMat(0xe2e8f0, 0.92, 0.18);

        // Chapa inferior da base com recorte central (Item 7 & Fig. 06: 552×400mm)
        const baseFrontBeam = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.22, 0.68), masieroBlueSteel);
        baseFrontBeam.position.set(0, -1.86, 1.08);
        baseGroup.add(baseFrontBeam);
        const baseBackBeam = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.22, 0.68), masieroBlueSteel);
        baseBackBeam.position.set(0, -1.86, -1.08);
        baseGroup.add(baseBackBeam);
        [-1.82, 1.82].forEach((x) => {
            const sidePlate = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 1.52), masieroBlueSteel);
            sidePlate.position.set(x, -1.86, 0);
            baseGroup.add(sidePlate);
        });

        // 2 Berços (saddles) laterais onde apoiam as flanges
        [-1.82, 1.82].forEach((x) => {
            [-1.12, 1.12].forEach((z) => {
                const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.88, 0.36), masieroBlueSteel);
                cradle.position.set(x, -1.36, z);
                baseGroup.add(cradle);
            });
        });

        // 4 Orelhas com Parafusos Sextavados M20 da base (Fig. 06 & Fig. 07)
        [-1.86, 1.86].forEach((bx) => {
            [-1.24, 1.24].forEach((bz) => {
                const boltHead = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.18, 6), chromeMat);
                boltHead.position.set(bx, -1.67, bz);
                baseGroup.add(boltHead);
            });
        });

        // Barras tirantes superiores + Olhal de içamento M12 (Fig. 02, 04, 05, 10)
        [-0.55, 0.55].forEach((z) => {
            const topTie = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 3.65, 20), masieroBlueSteel);
            topTie.rotation.z = Math.PI / 2;
            topTie.position.set(0, 1.56, z);
            baseGroup.add(topTie);
        });
        const eyeBridge = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 1.25), masieroBlueSteel);
        eyeBridge.position.set(0, 1.58, 0);
        baseGroup.add(eyeBridge);
        const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.065, 14, 28), chromeMat);
        eyeRing.position.set(0, 1.94, 0);
        baseGroup.add(eyeRing);
        const eyeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 16), chromeMat);
        eyeStem.position.set(0, 1.72, 0);
        baseGroup.add(eyeStem);

        registerPart(baseGroup, 'base', new THREE.Vector3(0, -0.85, 0));

        // =========================================================================
        // 2. DOIS MÓDULOS LATERAIS (ESQUERDO x=-1, DIREITO x=+1) — ASIC-M REAL
        //    Cada módulo tem: Flange (Item 1), Redutor 10:1 (Item 9), Eixo Árvore &
        //    Porca M80x2 (Itens 4 e 8), Rolamentos AXK/51116 (Itens 18-20) e
        //    3 conjuntos completos de Garfo + Anel MD + Rolamento + Pinos = 6/K7!
        // =========================================================================
        [-1, 1].forEach((side) => {
            const flangeX = side * 1.72;
            const moduleAxialExplode = side * 1.75; // Fig. 10: módulos se separam axialmente!

            // 2a. ITEM 1 — Flange lateral (porta garfo) com 3 guias radiais em V a 120°
            const flangeGroup = new THREE.Group();
            const flangeSteel = makeMat(0x94a3b8, 0.82, 0.28);
            const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.34, 48), flangeSteel);
            disc.rotation.z = Math.PI / 2;
            flangeGroup.add(disc);
            // Furo central de passagem do arame
            const centerHole = new THREE.Mesh(
                new THREE.CylinderGeometry(0.38, 0.38, 0.37, 28),
                makeMat(0x0f172a, 0.4, 0.7)
            );
            centerHole.rotation.z = Math.PI / 2;
            flangeGroup.add(centerHole);
            // 3 Guias radiais em V na face interna (idêntico à foto do Item 1!)
            const phaseOffset = side === -1 ? 0 : Math.PI / 3; // defasados 60° entre módulos
            for (let i = 0; i < 3; i++) {
                const a = Math.PI / 2 + phaseOffset + (i * 2 * Math.PI) / 3;
                const guide = new THREE.Mesh(
                    new THREE.BoxGeometry(0.14, 0.72, 0.38),
                    makeMat(0x334155, 0.75, 0.35)
                );
                guide.position.set(-side * 0.22, Math.sin(a) * 0.88, Math.cos(a) * 0.88);
                guide.rotation.x = -a;
                flangeGroup.add(guide);
            }
            flangeGroup.position.set(flangeX, 0, 0);
            registerPart(flangeGroup, 'flanges', new THREE.Vector3(moduleAxialExplode, 0, 0));

            // 2b. ITENS 18, 19 e 20 — Rolamento AXK 120155 + Chapa AS120155 + Rolamento 51116
            const axkGroup = new THREE.Group();
            const axkBearing = new THREE.Mesh(
                new THREE.TorusGeometry(0.76, 0.08, 14, 36),
                makeMat(0xf59e0b, 0.86, 0.24)
            );
            axkBearing.rotation.y = Math.PI / 2;
            axkGroup.add(axkBearing);
            const asPlate = new THREE.Mesh(
                new THREE.CylinderGeometry(0.86, 0.86, 0.05, 36),
                makeMat(0xcbd5e1, 0.9, 0.18)
            );
            asPlate.rotation.z = Math.PI / 2;
            asPlate.position.x = side * 0.09;
            axkGroup.add(asPlate);
            const bearing51116 = new THREE.Mesh(
                new THREE.TorusGeometry(0.54, 0.075, 14, 32),
                makeMat(0xd97706, 0.88, 0.22)
            );
            bearing51116.rotation.y = Math.PI / 2;
            bearing51116.position.x = side * 0.16;
            axkGroup.add(bearing51116);
            axkGroup.position.set(flangeX + side * 0.22, 0, 0);
            registerPart(axkGroup, 'rolamentos_axk', new THREE.Vector3(moduleAxialExplode + side * 0.65, 0, 0));

            // 2c. ITEM 9 — Redutor Atomat 10:1 (anel + caixa superior + visor contador + eixo catraca)
            const redutorGroup = new THREE.Group();
            const redutorBodyMat = makeMat(0x1e3a4c, 0.6, 0.38);
            const ringHousing = new THREE.Mesh(new THREE.CylinderGeometry(1.24, 1.24, 0.44, 42), redutorBodyMat);
            ringHousing.rotation.z = Math.PI / 2;
            redutorGroup.add(ringHousing);
            const topGearBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.68, 1.48), redutorBodyMat);
            topGearBox.position.set(0, 1.02, 0);
            redutorGroup.add(topGearBox);
            // Contador digital de voltas (Fig. 04 & 10)
            const counterBox = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.26, 0.42), makeMat(0x0f172a, 0.3, 0.5));
            counterBox.position.set(0, 1.08, 0.88);
            redutorGroup.add(counterBox);
            const counterScreen = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.04), makeMat(0xef4444, 0.1, 0.2));
            counterScreen.position.set(0, 1.08, 1.1);
            redutorGroup.add(counterScreen);
            // Eixo de entrada da chave catraca (Fig. 04 & 13/14)
            const crankShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.42, 16), chromeMat);
            crankShaft.rotation.x = Math.PI / 2;
            crankShaft.position.set(0, 1.08, -0.92);
            redutorGroup.add(crankShaft);
            redutorGroup.position.set(flangeX + side * 0.52, 0, 0);
            registerPart(redutorGroup, 'redutores', new THREE.Vector3(moduleAxialExplode + side * 1.45, 0, 0));

            // 2d. ITENS 4 e 8 — Eixo árvore + Porca de aperto M80×2
            const eixoPorcaGroup = new THREE.Group();
            const eixoArvore = new THREE.Mesh(
                new THREE.CylinderGeometry(0.52, 0.52, 0.62, 32),
                makeMat(0x64748b, 0.85, 0.25)
            );
            eixoArvore.rotation.z = Math.PI / 2;
            eixoPorcaGroup.add(eixoArvore);
            const porcaM80 = new THREE.Mesh(
                new THREE.CylinderGeometry(0.62, 0.62, 0.22, 8),
                makeMat(0xcbd5e1, 0.9, 0.2)
            );
            porcaM80.rotation.z = Math.PI / 2;
            porcaM80.position.x = side * 0.32;
            eixoPorcaGroup.add(porcaM80);
            eixoPorcaGroup.position.set(flangeX + side * 0.72, 0, 0);
            registerPart(eixoPorcaGroup, 'eixo_porca', new THREE.Vector3(moduleAxialExplode + side * 2.25, 0, 0));

            // 2e. 3 CONJUNTOS DE LAMINAÇÃO POR MÓDULO (6 NO TOTAL POR CASSETE ASIC-M!)
            const passX = side * 0.66;
            for (let i = 0; i < 3; i++) {
                const ang = Math.PI / 2 + phaseOffset + (i * 2 * Math.PI) / 3;
                const dirY = Math.sin(ang);
                const dirZ = Math.cos(ang);
                const radialVec = new THREE.Vector3(0, dirY, dirZ);

                // ITEM 21 — Anel de Laminação Metal Duro (Ø125 × Ø82 × 15mm)
                const anelGroup = new THREE.Group();
                const carbideRing = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.52, 0.52, 0.22, 42),
                    makeMat(0xdbeafe, 0.94, 0.14)
                );
                carbideRing.rotation.z = Math.PI / 2;
                anelGroup.add(carbideRing);
                const groove = new THREE.Mesh(
                    new THREE.TorusGeometry(0.515, 0.036, 12, 36),
                    makeMat(0x1e293b, 0.85, 0.28)
                );
                groove.rotation.y = Math.PI / 2;
                anelGroup.add(groove);
                anelGroup.position.set(passX, dirY * 0.62, dirZ * 0.62);
                registerPart(
                    anelGroup,
                    'aneis',
                    new THREE.Vector3(side * 0.65, dirY * 0.85, dirZ * 0.85),
                    radialVec
                );

                // ITEM 22 — Rolamento do Rolo / Mancal (Ø82 × Ø25 × 15mm)
                const rolRoloGroup = new THREE.Group();
                const mancal = new THREE.Mesh(
                    new THREE.TorusGeometry(0.28, 0.085, 16, 30),
                    makeMat(0xf59e0b, 0.86, 0.22)
                );
                mancal.rotation.y = Math.PI / 2;
                rolRoloGroup.add(mancal);
                rolRoloGroup.position.set(passX, dirY * 0.62, dirZ * 0.62);
                registerPart(
                    rolRoloGroup,
                    'rolamentos_rolo',
                    new THREE.Vector3(side * 0.95, dirY * 1.15, dirZ * 1.15),
                    radialVec
                );

                // ITEM 3 — Pino de refrigeração com passagem direta (c/ cotovelos de latão)
                const pinoRefrigGroup = new THREE.Group();
                const pinShaft = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.13, 0.13, 0.88, 24),
                    makeMat(0xf1f5f9, 0.95, 0.12)
                );
                pinShaft.rotation.z = Math.PI / 2;
                pinoRefrigGroup.add(pinShaft);
                // Conexões de latão nas pontas do pino (igual foto do Item 3!)
                [-0.46, 0.46].forEach((px) => {
                    const brassElbow = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.06, 0.06, 0.14, 12),
                        makeMat(0xd4a017, 0.85, 0.25)
                    );
                    brassElbow.position.set(px, 0.06, 0);
                    pinoRefrigGroup.add(brassElbow);
                });
                pinoRefrigGroup.position.set(passX, dirY * 0.62, dirZ * 0.62);
                registerPart(
                    pinoRefrigGroup,
                    'pinos_refrig',
                    new THREE.Vector3(side * 1.35, dirY * 1.45, dirZ * 1.45),
                    radialVec
                );

                // ITEM 2 — Garfo (suporte em U porta-rolo)
                const garfoGroup = new THREE.Group();
                const garfoMat = makeMat(0x334155, 0.72, 0.36);
                const garfoBack = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.32, 0.56), garfoMat);
                garfoBack.position.set(0, 0.34, 0);
                garfoGroup.add(garfoBack);
                [-0.28, 0.28].forEach((gx) => {
                    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.64, 0.52), garfoMat);
                    cheek.position.set(gx, 0.02, 0);
                    garfoGroup.add(cheek);
                });
                garfoGroup.position.set(passX, dirY * 0.76, dirZ * 0.76);
                garfoGroup.rotation.x = -(ang - Math.PI / 2);
                registerPart(
                    garfoGroup,
                    'garfos',
                    new THREE.Vector3(side * 1.15, dirY * 1.85, dirZ * 1.85),
                    radialVec
                );

                // ITENS 5 e 6 — Pinos Ø14mm e Ø25mm
                const pinosGroup = new THREE.Group();
                const pin25 = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.075, 0.075, 0.68, 16),
                    makeMat(0x94a3b8, 0.9, 0.2)
                );
                pin25.rotation.z = Math.PI / 2;
                pin25.position.set(0, 0.14, 0.16);
                pinosGroup.add(pin25);
                const pin14 = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.045, 0.045, 0.54, 14),
                    makeMat(0xe2e8f0, 0.92, 0.18)
                );
                pin14.rotation.z = Math.PI / 2;
                pin14.position.set(0, 0.14, -0.16);
                pinosGroup.add(pin14);
                pinosGroup.position.set(passX, dirY * 1.04, dirZ * 1.04);
                registerPart(
                    pinosGroup,
                    'pinos_14_25',
                    new THREE.Vector3(side * 1.45, dirY * 2.15, dirZ * 2.15),
                    radialVec
                );
            }
        });

        // =========================================================================
        // 3. ITENS 10, 11 e 12 — MANGUEIRAS DE REFRIGERAÇÃO (3/8") E LUBRIFICAÇÃO
        // =========================================================================
        const hoseGroup = new THREE.Group();
        const coolingHoseMat = makeMat(0x0ea5e9, 0.35, 0.45);
        const lubHoseMat = makeMat(0x94a3b8, 0.78, 0.32);

        // Entrada e Saída de Refrigeração 3/8" (Fig. 08: 450 L/h @ 5-6 BAR)
        [-0.42, 0.42].forEach((xOff) => {
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(xOff, -0.55, 1.05),
                new THREE.Vector3(xOff * 1.4, -1.15, 1.55),
                new THREE.Vector3(xOff * 1.7, -1.78, 2.05),
            ]);
            hoseGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 22, 0.055, 10, false), coolingHoseMat));
        });

        // Mangueiras de lubrificação 400mm / 500mm (Atomat)
        [-1.08, -0.78, -0.48, 0.48, 0.78, 1.08].forEach((xOff) => {
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(xOff, -1.22, 1.32),
                new THREE.Vector3(xOff * 0.85, -0.45, 1.38),
                new THREE.Vector3(xOff * 0.65, 0.15, 1.05),
            ]);
            hoseGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.032, 8, false), lubHoseMat));
        });
        registerPart(hoseGroup, 'mangueiras', new THREE.Vector3(0, -0.45, 1.85));

        // =========================================================================
        // 4. ITENS 13 a 17 — CONEXÕES 1/4 NPT, 1/8 BSP E 6 BICOS DE ENGRAXAR (Fig. 09)
        // =========================================================================
        const fittingsGroup = new THREE.Group();
        const brassMat = makeMat(0xeab308, 0.88, 0.24);
        // Régua frontal com os 6 bicos de engraxar 1/8 BSP (3 por lateral — Fig. 09)
        const manifoldBar = new THREE.Mesh(
            new THREE.BoxGeometry(2.6, 0.18, 0.2),
            makeMat(0x475569, 0.7, 0.35)
        );
        manifoldBar.position.set(0, -1.28, 1.32);
        fittingsGroup.add(manifoldBar);
        [-1.08, -0.78, -0.48, 0.48, 0.78, 1.08].forEach((xPos) => {
            const nipple = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.055, 0.18, 12), brassMat);
            nipple.rotation.x = Math.PI / 2;
            nipple.position.set(xPos, -1.28, 1.46);
            fittingsGroup.add(nipple);
        });
        registerPart(fittingsGroup, 'conexoes_bicos', new THREE.Vector3(0, -0.75, 2.15));

        // =========================================================================
        // 5. FIO DE AÇO PASSANDO NO CENTRO (EIXO DE LAMINAÇÃO — Fig. 05)
        // =========================================================================
        const wireMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0284c7,
            emissiveIntensity: 0.45,
            metalness: 0.9,
            roughness: 0.18,
        });
        const wireMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.048, 7.6, 18), wireMat);
        wireMesh.rotation.z = Math.PI / 2;
        scene.add(wireMesh);

        // Raycaster para seleção direta por clique nas peças 3D
        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        let pointerDownPos = { x: 0, y: 0 };

        const onPointerDown = (e: PointerEvent) => {
            pointerDownPos = { x: e.clientX, y: e.clientY };
        };

        const onPointerUp = (e: PointerEvent) => {
            const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
            if (dist > 6) return;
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

        const syncSize = () => {
            if (!container) return;
            const w = container.clientWidth;
            const h = container.clientHeight;
            if (w < 10 || h < 10) return;
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.setSize(w, h, false);
        };
        window.addEventListener('resize', syncSize);
        let resizeObserver: ResizeObserver | null = null;
        if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver(() => syncSize());
            resizeObserver.observe(container);
        }
        // Sincroniza novamente após o layout do modal assentar
        const initialResizeTimer = window.setTimeout(syncSize, 60);

        let rafId = 0;
        const clock = new THREE.Clock();

        const animate = () => {
            rafId = requestAnimationFrame(animate);
            const t = clock.getElapsedTime();

            explodeCurrentRef.current += (explodeTargetRef.current - explodeCurrentRef.current) * 0.12;
            rollClosureCurrentRef.current += (rollClosureTargetRef.current - rollClosureCurrentRef.current) * 0.14;
            const f = explodeCurrentRef.current;
            // Deslocamento radial de regulagem dos rolos (0 = aberto +0.11, 1 = fechado -0.07)
            const closureOffset = (0.5 - rollClosureCurrentRef.current) * 0.18;

            const sel = selectedGroupRef.current;
            const lowSet = lowStockRef.current;
            const pulse = (Math.sin(t * 5) + 1) * 0.5;

            for (const p of parts) {
                p.object.position.copy(p.basePos).addScaledVector(p.explodeOffset, f);
                if (p.radialDir) {
                    p.object.position.addScaledVector(p.radialDir, closureOffset);
                }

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
            window.clearTimeout(initialResizeTimer);
            window.removeEventListener('resize', syncSize);
            if (resizeObserver) resizeObserver.disconnect();
            renderer.domElement.removeEventListener('pointerdown', onPointerDown);
            renderer.domElement.removeEventListener('pointerup', onPointerUp);
            controls.dispose();
            renderer.dispose();
        };
    }, []);

    return (
        <div className="relative w-full h-full min-h-[380px] rounded-xl overflow-hidden bg-[#09111f] border border-slate-700">
            <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
            <div className="pointer-events-none absolute bottom-2.5 left-3 right-3 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-bold text-slate-300/90">
                <span className="px-2 py-0.5 rounded bg-slate-950/75 border border-white/10">
                    🖱️ Arraste: Girar 360° • Scroll: Zoom • Clique: Selecionar Peça
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-950/75 border border-white/10 text-cyan-300">
                    MCL Masiero / Atomat ASIC-M • 2 Módulos (6 Rolos 120°) • 552×400×341mm
                </span>
            </div>
        </div>
    );
};

export default TrefilaK7Viewer3D;
