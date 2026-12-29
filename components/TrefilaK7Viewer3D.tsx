import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { K7MeshGroupId } from '../services/trefilaK7Service';

interface TrefilaK7Viewer3DProps {
    explodeFactor: number; // 0 = montado, 1 = totalmente explodido (Fig. 10)
    rollClosure?: number; // 0 = rolos abertos (Fig. 13), 1 = rolos fechados (Fig. 14)
    isolateSelected?: boolean; // true = destaca apenas a peça selecionada (fade no restante)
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
    radialDir?: THREE.Vector3;
    meshes: THREE.Mesh[];
}

// Textura procedural: aço usinado escovado (flanges, garfos e anéis)
function createBrushedSteelTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#c8d2dc';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
        const v = 185 + Math.floor(Math.random() * 48);
        ctx.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
        ctx.fillRect(0, y, 256, 1.5);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    return tex;
}

// Textura procedural: mangueira trançada malha de aço inox com listra azul (mod. Atomat)
function createBraidedHoseTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 128, 128);
    ctx.lineWidth = 4;
    for (let i = -128; i < 256; i += 14) {
        ctx.strokeStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 128, 128);
        ctx.stroke();

        ctx.strokeStyle = '#475569';
        ctx.beginPath();
        ctx.moveTo(i + 7, 0);
        ctx.lineTo(i + 135, 128);
        ctx.stroke();

        ctx.strokeStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.moveTo(i + 128, 0);
        ctx.lineTo(i, 128);
        ctx.stroke();
    }
    // Listra azul helicoidal característica das mangueiras Atomat
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 24);
    ctx.lineTo(128, 152);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -104);
    ctx.lineTo(128, 24);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 2);
    return tex;
}

// Textura procedural: contador laranja + placa ABRIR / FECHAR do Redutor Atomat 10:1
function createCounterPlateTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#181e27';
    ctx.fillRect(0, 0, 256, 256);

    // Visor laranja com dígitos
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(28, 22, 200, 62);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(40, 32, 176, 42);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 34px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('0 0 0 4', 128, 65);

    // Placa prateada ABRIR / FECHAR
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(28, 108, 200, 118);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(28, 108, 200, 118);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('ABRIR   FECHAR', 128, 138);
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText('↺     ↻', 128, 192);

    return new THREE.CanvasTexture(c);
}

// Textura procedural: plaqueta metálica MCL ASIC-M na barra superior
function createNameplateTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 88);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CASSETES DE LAMINAÇÃO', 128, 30);
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('MCL • ASIC-M', 128, 60);
    ctx.font = 'bold 14px monospace';
    ctx.fillText('ATOMAT 10:1', 128, 82);
    return new THREE.CanvasTexture(c);
}

// Helper: Parafuso Allen cilíndrico realista (cabeça + sextavado interno escuro)
function createAllenBolt(radius = 0.065, height = 0.08, boltMat: THREE.Material, darkMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const head = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 16), boltMat);
    g.add(head);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, 0.015, 6), darkMat);
    socket.position.y = height / 2 + 0.002;
    g.add(socket);
    return g;
}

// Helper: Bico de engraxar reto 1/8 BSP (sextavado + pescoço + esfera ponta)
function createGreaseNipple(chromeMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const hexBase = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.07, 6), chromeMat);
    g.add(hexBase);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.07, 12), chromeMat);
    neck.position.y = 0.065;
    g.add(neck);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), chromeMat);
    tip.position.y = 0.105;
    g.add(tip);
    return g;
}

const TrefilaK7Viewer3D: React.FC<TrefilaK7Viewer3DProps> = ({
    explodeFactor,
    rollClosure = 0.5,
    isolateSelected = false,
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
    const isolateSelectedRef = useRef(isolateSelected);
    const selectedGroupRef = useRef<K7MeshGroupId | null>(selectedGroup);
    const lowStockRef = useRef<Set<K7MeshGroupId>>(lowStockGroups);
    const onSelectRef = useRef(onSelectGroup);
    const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
    const controlsRef = useRef<OrbitControls | null>(null);

    explodeTargetRef.current = explodeFactor;
    rollClosureTargetRef.current = rollClosure;
    isolateSelectedRef.current = isolateSelected;
    selectedGroupRef.current = selectedGroup;
    lowStockRef.current = lowStockGroups;
    onSelectRef.current = onSelectGroup;

    useEffect(() => {
        if (!cameraPresetTrigger || !cameraRef.current || !controlsRef.current) return;
        const cam = cameraRef.current;
        const ctrl = controlsRef.current;
        ctrl.target.set(0, 0, 0);
        if (cameraPresetTrigger.view === 'front') cam.position.set(0, 0.35, 8.0);
        else if (cameraPresetTrigger.view === 'side') cam.position.set(8.4, 0.4, 0.1);
        else if (cameraPresetTrigger.view === 'top') cam.position.set(0, 8.6, 0.4);
        else cam.position.set(5.4, 2.7, 5.8);
        ctrl.update();
    }, [cameraPresetTrigger]);

    useEffect(() => {
        const container = mountRef.current;
        if (!container) return;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#0c1526');

        const width = Math.max(container.clientWidth, 320);
        const height = Math.max(container.clientHeight, 320);
        const camera = new THREE.PerspectiveCamera(39, width / height, 0.1, 100);
        camera.position.set(5.4, 2.7, 5.8);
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
        renderer.toneMappingExposure = 1.24;
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.set(0, 0, 0);
        controls.enableDamping = true;
        controls.dampingFactor = 0.07;
        controls.minDistance = 3.0;
        controls.maxDistance = 18;
        controls.update();
        controlsRef.current = controls;

        // Iluminação de estúdio industrial (realça brilho do aço usinado, malha trançada e pintura azul MCL)
        scene.add(new THREE.AmbientLight(0xffffff, 0.62));
        scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x1e293b, 0.95));

        const keyLight = new THREE.DirectionalLight(0xffffff, 1.7);
        keyLight.position.set(6, 9, 8);
        keyLight.castShadow = true;
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.85);
        fillLight.position.set(-7, 4, -5);
        scene.add(fillLight);

        const rimLight = new THREE.DirectionalLight(0xfde68a, 0.5);
        rimLight.position.set(0, -4, 7);
        scene.add(rimLight);

        const grid = new THREE.GridHelper(18, 28, 0x334155, 0x1e293b);
        grid.position.y = -2.18;
        scene.add(grid);

        // Texturas procedurais
        const brushedTex = createBrushedSteelTexture();
        const braidedTex = createBraidedHoseTexture();
        const counterTex = createCounterPlateTexture();
        const nameplateTex = createNameplateTexture();

        const makeMat = (color: number, metalness: number, roughness: number, map?: THREE.Texture) =>
            new THREE.MeshStandardMaterial({ color, metalness, roughness, ...(map ? { map } : {}) });

        // Paleta fiel à foto real MCL Masiero ASIC-M
        const mclSkyBlue = makeMat(0x63a9db, 0.28, 0.36);
        const brushedSteel = makeMat(0xdce4ec, 0.86, 0.22, brushedTex);
        const machinedSteel = makeMat(0xb8c4d0, 0.88, 0.24, brushedTex);
        const darkOxide = makeMat(0x232a35, 0.65, 0.42);
        const socketDark = makeMat(0x090d14, 0.2, 0.85);
        const chromeMat = makeMat(0xf1f5f9, 0.95, 0.14);
        const blackRubberMat = makeMat(0x14181f, 0.15, 0.72);
        const braidedHoseMat = makeMat(0xe2e8f0, 0.72, 0.3, braidedTex);
        const brassMat = makeMat(0xd9a426, 0.88, 0.24);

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
        // 1. ITEM 7 — BASE SOLDADA AZUL MCL (150mm) + BARRA SUPERIOR + PLAQUETA + M20
        // =========================================================================
        const baseGroup = new THREE.Group();

        // Vigas longitudinais da base azul (recorte central aberto igual foto/Item 7)
        const baseFront = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.24, 0.7), mclSkyBlue);
        baseFront.position.set(0, -1.86, 1.12);
        baseGroup.add(baseFront);
        const baseBack = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.24, 0.7), mclSkyBlue);
        baseBack.position.set(0, -1.86, -1.12);
        baseGroup.add(baseBack);
        [-1.82, 1.82].forEach((x) => {
            const sidePlate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.24, 1.56), mclSkyBlue);
            sidePlate.position.set(x, -1.86, 0);
            baseGroup.add(sidePlate);
        });

        // Berços + nervuras triangulares azuis apoiando as flanges
        [-1.82, 1.82].forEach((x) => {
            [-1.14, 1.14].forEach((z) => {
                const cradle = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.92, 0.36), mclSkyBlue);
                cradle.position.set(x, -1.34, z);
                baseGroup.add(cradle);
                // Parafuso de fixação lateral da flange no berço
                const sideBolt = createAllenBolt(0.065, 0.09, chromeMat, socketDark);
                sideBolt.rotation.x = z > 0 ? Math.PI / 2 : -Math.PI / 2;
                sideBolt.position.set(x, -1.25, z > 0 ? z + 0.21 : z - 0.21);
                baseGroup.add(sideBolt);
            });
        });

        // 4 Parafusos Sextavados M20 + arruelas nos 4 cantos da base (Fig. 06 & 07)
        [-1.92, 1.92].forEach((bx) => {
            [-1.26, 1.26].forEach((bz) => {
                const washer = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 20), chromeMat);
                washer.position.set(bx, -1.72, bz);
                baseGroup.add(washer);
                const hexM20 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 6), chromeMat);
                hexM20.position.set(bx, -1.64, bz);
                baseGroup.add(hexM20);
            });
        });

        // Barra tirante superior azul + plaqueta prateada MCL ASIC-M + olhal M12
        const topTieBar = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.32, 0.44), mclSkyBlue);
        topTieBar.position.set(0, 1.54, 0.18);
        baseGroup.add(topTieBar);
        const topBackBar = new THREE.Mesh(new THREE.BoxGeometry(3.26, 0.22, 0.28), mclSkyBlue);
        topBackBar.position.set(0, 1.48, -0.68);
        baseGroup.add(topBackBar);
        // Plaqueta metálica MCL ASIC-M na face frontal da barra superior
        const nameplate = new THREE.Mesh(
            new THREE.BoxGeometry(0.92, 0.3, 0.03),
            makeMat(0xffffff, 0.45, 0.35, nameplateTex)
        );
        nameplate.position.set(0, 1.54, 0.415);
        baseGroup.add(nameplate);
        // Olhal de içamento M12
        const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.068, 16, 32), chromeMat);
        eyeRing.position.set(0, 1.98, 0.18);
        baseGroup.add(eyeRing);
        const eyeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.22, 16), chromeMat);
        eyeStem.position.set(0, 1.74, 0.18);
        baseGroup.add(eyeStem);

        registerPart(baseGroup, 'base', new THREE.Vector3(0, -0.9, 0));

        // =========================================================================
        // 2. DOIS MÓDULOS LATERAIS (ESQUERDO x=-1, DIREITO x=+1) — ASIC-M REAL
        // =========================================================================
        [-1, 1].forEach((side) => {
            const flangeX = side * 1.68;
            const moduleAxialExplode = side * 1.85;

            // 2a. ITEM 1 — Flange lateral de aço inox escovado com parafusos Allen periféricos
            const flangeGroup = new THREE.Group();
            const outerDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.66, 1.66, 0.36, 56), brushedSteel);
            outerDisc.rotation.z = Math.PI / 2;
            flangeGroup.add(outerDisc);
            // Chanfro externo usinado
            const chamfer = new THREE.Mesh(new THREE.TorusGeometry(1.64, 0.035, 10, 48), chromeMat);
            chamfer.rotation.y = Math.PI / 2;
            chamfer.position.x = side * 0.17;
            flangeGroup.add(chamfer);
            // Furo central de passagem do arame
            const centerBore = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.4, 32), socketDark);
            centerBore.rotation.z = Math.PI / 2;
            flangeGroup.add(centerBore);

            // 8 Parafusos Allen na borda externa da flange
            for (let b = 0; b < 8; b++) {
                const ba = (b * Math.PI * 2) / 8 + Math.PI / 8;
                const bolt = createAllenBolt(0.058, 0.06, chromeMat, socketDark);
                bolt.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
                bolt.position.set(side * 0.19, Math.sin(ba) * 1.46, Math.cos(ba) * 1.46);
                flangeGroup.add(bolt);
            }

            // 3 Guias radiais em V na face interna (Item 1)
            const phaseOffset = side === -1 ? 0 : Math.PI / 3;
            for (let i = 0; i < 3; i++) {
                const a = Math.PI / 2 + phaseOffset + (i * 2 * Math.PI) / 3;
                const guide = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.78, 0.42), darkOxide);
                guide.position.set(-side * 0.24, Math.sin(a) * 0.88, Math.cos(a) * 0.88);
                guide.rotation.x = -a;
                flangeGroup.add(guide);
            }
            flangeGroup.position.set(flangeX, 0, 0);
            registerPart(flangeGroup, 'flanges', new THREE.Vector3(moduleAxialExplode, 0, 0));

            // 2b. ITENS 18, 19 e 20 — Rolamento AXK 120155 + Chapa AS120155 + Rolamento 51116
            const axkGroup = new THREE.Group();
            const axkBearing = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.08, 16, 36), brassMat);
            axkBearing.rotation.y = Math.PI / 2;
            axkGroup.add(axkBearing);
            const asPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.05, 36), chromeMat);
            asPlate.rotation.z = Math.PI / 2;
            asPlate.position.x = side * 0.09;
            axkGroup.add(asPlate);
            const bearing51116 = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.075, 16, 32), makeMat(0xd97706, 0.88, 0.22));
            bearing51116.rotation.y = Math.PI / 2;
            bearing51116.position.x = side * 0.16;
            axkGroup.add(bearing51116);
            axkGroup.position.set(flangeX + side * 0.22, 0, 0);
            registerPart(axkGroup, 'rolamentos_axk', new THREE.Vector3(moduleAxialExplode + side * 0.65, 0, 0));

            // 2c. ITEM 9 — Redutor Atomat 10:1 (preto fosco + 6 Allen + contador laranja + eixo sextavado)
            const redutorGroup = new THREE.Group();
            const ringHousing = new THREE.Mesh(new THREE.CylinderGeometry(1.24, 1.24, 0.48, 48), darkOxide);
            ringHousing.rotation.z = Math.PI / 2;
            redutorGroup.add(ringHousing);

            // 6 Parafusos Allen na face externa do Redutor (igual foto real!)
            for (let b = 0; b < 6; b++) {
                const ba = (b * Math.PI * 2) / 6;
                const allen = createAllenBolt(0.068, 0.08, makeMat(0x64748b, 0.85, 0.28), socketDark);
                allen.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
                allen.position.set(side * 0.25, Math.sin(ba) * 1.04, Math.cos(ba) * 1.04);
                redutorGroup.add(allen);
            }

            // Caixa superior retangular do redutor + 3 bicos graxeiros no topo
            const topGearBox = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.66, 1.55), darkOxide);
            topGearBox.position.set(0, 1.02, -0.05);
            redutorGroup.add(topGearBox);
            [-0.48, 0.05, 0.56].forEach((gz) => {
                const nip = createGreaseNipple(chromeMat);
                nip.position.set(0, 1.38, gz);
                redutorGroup.add(nip);
            });

            // Caixa do contador laranja + placa ABRIR / FECHAR
            const counterBox = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.68, 0.46), makeMat(0x111827, 0.4, 0.5));
            counterBox.position.set(0, 0.96, 0.92);
            redutorGroup.add(counterBox);
            const counterFace = new THREE.Mesh(
                new THREE.PlaneGeometry(0.46, 0.62),
                new THREE.MeshStandardMaterial({ map: counterTex, roughness: 0.35, metalness: 0.1 })
            );
            counterFace.position.set(0, 0.96, 1.155);
            redutorGroup.add(counterFace);

            // Eixo sextavado da chave catraca (igual à foto!)
            const hexCrank = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.42, 6), chromeMat);
            hexCrank.rotation.x = Math.PI / 2;
            hexCrank.position.set(0, 0.72, 1.32);
            redutorGroup.add(hexCrank);
            const crankHole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.44, 12), socketDark);
            crankHole.rotation.x = Math.PI / 2;
            crankHole.position.set(0, 0.72, 1.32);
            redutorGroup.add(crankHole);

            redutorGroup.position.set(flangeX + side * 0.52, 0, 0);
            registerPart(redutorGroup, 'redutores', new THREE.Vector3(moduleAxialExplode + side * 1.48, 0, 0));

            // 2d. ITENS 4 e 8 — Eixo árvore + Porca de aperto M80×2 (face externa central)
            const eixoPorcaGroup = new THREE.Group();
            const eixoArvore = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 0.56, 36), machinedSteel);
            eixoArvore.rotation.z = Math.PI / 2;
            eixoPorcaGroup.add(eixoArvore);
            const innerRing = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.6, 28), socketDark);
            innerRing.rotation.z = Math.PI / 2;
            eixoPorcaGroup.add(innerRing);
            const porcaM80 = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.2, 8), chromeMat);
            porcaM80.rotation.z = Math.PI / 2;
            porcaM80.position.x = side * 0.28;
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

                // ITEM 21 — Anel de Laminação Metal Duro MODELO RO (MEDIDAS REAIS: Ø125,00 × Ø82,00 × 14,95mm)
                // Perfil LatheGeometry real: furo interno Ø82mm, faces planas, chanfros 45° nos dois lados e canal central!
                const anelGroup = new THREE.Group();
                const roProfile = [
                    new THREE.Vector2(0.34, -0.075), // furo interno Ø82mm (borda esq)
                    new THREE.Vector2(0.47, -0.075), // face lateral esq
                    new THREE.Vector2(0.535, -0.028), // chanfro 45° esq
                    new THREE.Vector2(0.518, 0.0),    // canal central de laminação
                    new THREE.Vector2(0.535, 0.028),  // chanfro 45° dir
                    new THREE.Vector2(0.47, 0.075),   // face lateral dir
                    new THREE.Vector2(0.34, 0.075),   // furo interno Ø82mm (borda dir)
                    new THREE.Vector2(0.34, -0.075),  // fecha seção
                ];
                const roGeo = new THREE.LatheGeometry(roProfile, 56);
                const roRingMesh = new THREE.Mesh(roGeo, brushedSteel);
                roRingMesh.rotation.z = Math.PI / 2;
                anelGroup.add(roRingMesh);
                // Friso escuro fino no fundo do canal de laminação
                const grooveLine = new THREE.Mesh(new THREE.TorusGeometry(0.519, 0.012, 10, 48), darkOxide);
                grooveLine.rotation.y = Math.PI / 2;
                anelGroup.add(grooveLine);
                anelGroup.position.set(passX, dirY * 0.62, dirZ * 0.62);
                registerPart(anelGroup, 'aneis', new THREE.Vector3(side * 0.65, dirY * 0.85, dirZ * 0.85), radialVec);

                // ITEM 22 — CONJUNTO CUBO CÔNICO PORTA-ANEL (47,85mm) + MANCAL Ø82×Ø25 + PORCA CASTELO 4 RASGOS (Ø90,15mm)
                // Modelado fielmente dos vídeos asic-21_2/3/4 e fotos asic-21_6/8/9/11:
                // Encaixa diretamente na haste Ø25mm do Item 3 (Pino de Refrigeração 145,07mm)!
                const rolRoloGroup = new THREE.Group();
                const hubDir = side;

                // 1) Base cônica preta do cubo porta-anel (com chanfro cônico característico)
                const coneHubProfile = [
                    new THREE.Vector2(0.21, -0.21),
                    new THREE.Vector2(0.37, -0.21),
                    new THREE.Vector2(0.41, -0.09),
                    new THREE.Vector2(0.338, -0.09),
                    new THREE.Vector2(0.338, 0.16),
                    new THREE.Vector2(0.21, 0.16),
                    new THREE.Vector2(0.21, -0.21),
                ];
                const coneHubMesh = new THREE.Mesh(new THREE.LatheGeometry(coneHubProfile, 44), darkOxide);
                coneHubMesh.rotation.z = Math.PI / 2;
                coneHubMesh.scale.y = hubDir;
                rolRoloGroup.add(coneHubMesh);

                // 2) Rebaixos planos paralelos na base do cubo (vistos no vídeo asic-21_4 aos 00:04–00:06)
                [-0.36, 0.36].forEach((fz) => {
                    const flatFace = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.32, 0.04), machinedSteel);
                    flatFace.position.set(-hubDir * 0.15, 0, fz);
                    rolRoloGroup.add(flatFace);
                });

                // 3) Porca Castelo de Travamento Ø90,15mm com 4 rasgos para chave gancho (foto asic-21_11 & vídeo 3/4!)
                const castleNut = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.39, 0.39, 0.095, 40),
                    makeMat(0x52463a, 0.72, 0.38)
                );
                castleNut.rotation.z = Math.PI / 2;
                castleNut.position.x = hubDir * 0.13;
                rolRoloGroup.add(castleNut);
                // 4 rasgos radiais a 90° na porca castelo
                for (let n = 0; n < 4; n++) {
                    const na = (n * Math.PI) / 2;
                    const notch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.065, 0.065), socketDark);
                    notch.position.set(hubDir * 0.135, Math.sin(na) * 0.375, Math.cos(na) * 0.375);
                    rolRoloGroup.add(notch);
                }

                // 4) Rolamento / Mancal interno (pista + gaiola + bucha interna Ø25mm com 2 furos axiais)
                const bearingCage = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.042, 12, 32), brassMat);
                bearingCage.rotation.y = Math.PI / 2;
                bearingCage.position.x = hubDir * 0.11;
                rolRoloGroup.add(bearingCage);

                const innerBushing = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.21, 0.21, 0.38, 32),
                    brushedSteel
                );
                innerBushing.rotation.z = Math.PI / 2;
                rolRoloGroup.add(innerBushing);

                // Furo central Ø25mm (onde desliza o Item 3) + 2 furos axiais de extração/lubrificação (vídeo 4!)
                const bore25 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.41, 24), socketDark);
                bore25.rotation.z = Math.PI / 2;
                rolRoloGroup.add(bore25);
                [-0.165, 0.165].forEach((hy) => {
                    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.03, 12), socketDark);
                    hole.rotation.z = Math.PI / 2;
                    hole.position.set(-hubDir * 0.19, hy, 0);
                    rolRoloGroup.add(hole);
                });

                rolRoloGroup.position.set(passX, dirY * 0.62, dirZ * 0.62);
                registerPart(rolRoloGroup, 'rolamentos_rolo', new THREE.Vector3(side * 0.98, dirY * 1.15, dirZ * 1.15), radialVec);

                // ITEM 3 — Pino de refrigeração com passagem direta (MODELAGEM REAL: 145,07mm)
                // Baseado na foto c/ paquímetro (145,07mm) e vídeo 360° real da peça:
                // [Cabeça c/ 2 rebaixos planos] + [Colar Ø35mm c/ conexão lateral de graxa] +
                // [Haste retificada Ø25mm c/ furo radial de lubrificação no centro] +
                // [Ponta c/ rosca fina + furo passante de refrigeração + porca sextavada]
                const pinoRefrigGroup = new THREE.Group();
                const dirSign = side; // colar voltado p/ fora, rosca+porca p/ dentro

                // 1) Haste principal retificada Ø25mm (~96mm proporcionais)
                const pinShaft = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.115, 0.115, 0.72, 28),
                    chromeMat
                );
                pinShaft.rotation.z = Math.PI / 2;
                pinShaft.position.x = -dirSign * 0.04;
                pinoRefrigGroup.add(pinShaft);

                // Furo radial de saída de graxa bem no centro da haste (visto aos 00:02 e 00:05 do vídeo!)
                const radialGreasePort = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.022, 0.022, 0.03, 12),
                    socketDark
                );
                radialGreasePort.position.set(-dirSign * 0.04, 0.11, 0);
                pinoRefrigGroup.add(radialGreasePort);

                // 2) Colar escalonado Ø35mm (~25mm proporcionais) na extremidade externa
                const collar = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.165, 0.165, 0.19, 32),
                    brushedSteel
                );
                collar.rotation.z = Math.PI / 2;
                collar.position.x = dirSign * 0.39;
                pinoRefrigGroup.add(collar);

                // Conexão/bujão sextavado radial de graxa na lateral do colar (visto aos 00:02 e 00:12!)
                const sideGreasePlug = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.045, 0.045, 0.08, 6),
                    chromeMat
                );
                sideGreasePlug.position.set(dirSign * 0.39, 0.185, 0);
                pinoRefrigGroup.add(sideGreasePlug);
                const sidePlugBore = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.022, 0.022, 0.02, 10),
                    socketDark
                );
                sidePlugBore.position.set(dirSign * 0.39, 0.225, 0);
                pinoRefrigGroup.add(sidePlugBore);

                // 3) Cabeça c/ rebaixos paralelos p/ chave (~10mm) na ponta do colar + furo passante
                const wrenchBoss = new THREE.Mesh(
                    new THREE.BoxGeometry(0.09, 0.21, 0.26),
                    machinedSteel
                );
                wrenchBoss.position.x = dirSign * 0.525;
                pinoRefrigGroup.add(wrenchBoss);
                const headThroughBore = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.058, 0.058, 0.04, 18),
                    socketDark
                );
                headThroughBore.rotation.z = Math.PI / 2;
                headThroughBore.position.x = dirSign * 0.56;
                pinoRefrigGroup.add(headThroughBore);

                // 4) Ponta roscada fina (~14mm) + filetes de rosca + furo passante central de água
                const threadCore = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.105, 0.105, 0.13, 24),
                    darkOxide
                );
                threadCore.rotation.z = Math.PI / 2;
                threadCore.position.x = -dirSign * 0.46;
                pinoRefrigGroup.add(threadCore);
                for (let tr = 0; tr < 5; tr++) {
                    const threadRing = new THREE.Mesh(
                        new THREE.TorusGeometry(0.108, 0.008, 8, 24),
                        machinedSteel
                    );
                    threadRing.rotation.y = Math.PI / 2;
                    threadRing.position.x = -dirSign * (0.415 + tr * 0.022);
                    pinoRefrigGroup.add(threadRing);
                }
                const tailThroughBore = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.058, 0.058, 0.04, 18),
                    socketDark
                );
                tailThroughBore.rotation.z = Math.PI / 2;
                tailThroughBore.position.x = -dirSign * 0.52;
                pinoRefrigGroup.add(tailThroughBore);

                // 5) Porca sextavada grande de travamento na ponta roscada (vista aos 00:15–00:19 do vídeo!)
                const lockHexNut = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.185, 0.185, 0.11, 6),
                    brushedSteel
                );
                lockHexNut.rotation.z = Math.PI / 2;
                lockHexNut.position.x = -dirSign * 0.455;
                pinoRefrigGroup.add(lockHexNut);

                pinoRefrigGroup.position.set(passX, dirY * 0.62, dirZ * 0.62);
                registerPart(pinoRefrigGroup, 'pinos_refrig', new THREE.Vector3(side * 1.35, dirY * 1.45, dirZ * 1.45), radialVec);

                // ITEM 2 — Garfo usinado (bloco em U + parafusos Allen de trava)
                const garfoGroup = new THREE.Group();
                const garfoBack = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.34, 0.58), machinedSteel);
                garfoBack.position.set(0, 0.36, 0);
                garfoGroup.add(garfoBack);
                [-0.3, 0.3].forEach((gx) => {
                    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.66, 0.54), machinedSteel);
                    cheek.position.set(gx, 0.02, 0);
                    garfoGroup.add(cheek);
                    const lockBolt = createAllenBolt(0.055, 0.07, darkOxide, socketDark);
                    lockBolt.position.set(gx, 0.55, 0);
                    garfoGroup.add(lockBolt);
                });
                garfoGroup.position.set(passX, dirY * 0.76, dirZ * 0.76);
                garfoGroup.rotation.x = -(ang - Math.PI / 2);
                registerPart(garfoGroup, 'garfos', new THREE.Vector3(side * 1.15, dirY * 1.85, dirZ * 1.85), radialVec);

                // ITENS 5 e 6 — Pinos Ø14mm e Ø25mm
                const pinosGroup = new THREE.Group();
                const pin25 = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.7, 18), machinedSteel);
                pin25.rotation.z = Math.PI / 2;
                pin25.position.set(0, 0.14, 0.16);
                pinosGroup.add(pin25);
                const pin14 = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.56, 16), chromeMat);
                pin14.rotation.z = Math.PI / 2;
                pin14.position.set(0, 0.14, -0.16);
                pinosGroup.add(pin14);
                pinosGroup.position.set(passX, dirY * 1.05, dirZ * 1.05);
                registerPart(pinosGroup, 'pinos_14_25', new THREE.Vector3(side * 1.45, dirY * 2.15, dirZ * 2.15), radialVec);
            }
        });

        // =========================================================================
        // 3. ITENS 13 a 17 — BARRA FRONTAL AZUL COM 6 BICOS DE ENGRAXAR (TOPO) E
        //    6 CONEXÕES SEXTAVADAS (EMBAIXO) — EXATAMENTE COMO NA FOTO REAL!
        // =========================================================================
        const fittingsGroup = new THREE.Group();
        const frontManifoldBar = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.28, 0.34), mclSkyBlue);
        frontManifoldBar.position.set(0, -0.42, 1.38);
        fittingsGroup.add(frontManifoldBar);

        const nippleXs = [-1.14, -0.82, -0.5, 0.5, 0.82, 1.14];
        nippleXs.forEach((xPos) => {
            // Bico de engraxar 1/8 BSP no TOPO da barra azul (igual foto!)
            const nip = createGreaseNipple(chromeMat);
            nip.position.set(xPos, -0.24, 1.38);
            fittingsGroup.add(nip);

            // Conexão sextavada 1/8 BSP saindo por BAIXO da barra azul
            const crimpHex = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.14, 6), chromeMat);
            crimpHex.position.set(xPos, -0.62, 1.38);
            fittingsGroup.add(crimpHex);
            const crimpCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.12, 14), machinedSteel);
            crimpCollar.position.set(xPos, -0.74, 1.38);
            fittingsGroup.add(crimpCollar);
        });
        registerPart(fittingsGroup, 'conexoes_bicos', new THREE.Vector3(0, -0.35, 1.85));

        // =========================================================================
        // 4. ITENS 10, 11 e 12 — MANGUEIRAS TRANÇADAS DE LUBRIFICAÇÃO (6x) +
        //    MANGUEIRAS PRETAS DE REFRIGERAÇÃO 3/8" COM ABRAÇADEIRAS INOX
        // =========================================================================
        const hoseGroup = new THREE.Group();

        // 6 Mangueiras trançadas de malha de aço inox (400mm / 500mm) fazendo curva por baixo da barra azul
        nippleXs.forEach((xPos, idx) => {
            const targetY = idx % 3 === 0 ? 0.65 : idx % 3 === 1 ? -0.35 : -0.75;
            const targetZ = idx % 3 === 0 ? 0.72 : 0.88;
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(xPos, -0.78, 1.38),
                new THREE.Vector3(xPos * 0.96, -1.32, 1.48),
                new THREE.Vector3(xPos * 0.85, -1.46, 1.1),
                new THREE.Vector3(xPos * 0.72, targetY, targetZ),
            ]);
            const braidedTube = new THREE.Mesh(new THREE.TubeGeometry(curve, 26, 0.044, 12, false), braidedHoseMat);
            hoseGroup.add(braidedTube);
        });

        // 2 Mangueiras trançadas superiores subindo pelos lados das flanges (como na foto!)
        [-1.08, 1.08].forEach((xPos) => {
            const topCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(xPos, -0.25, 1.24),
                new THREE.Vector3(xPos * 0.92, 0.62, 1.18),
                new THREE.Vector3(xPos * 0.75, 1.38, 0.76),
                new THREE.Vector3(xPos * 0.5, 1.15, 0.35),
            ]);
            hoseGroup.add(new THREE.Mesh(new THREE.TubeGeometry(topCurve, 24, 0.042, 12, false), braidedHoseMat));
        });

        // Mangueiras pretas de borracha 3/8" (Refrigeração 300 PSI) com abraçadeiras inox!
        const coolingRoutes = [
            [
                new THREE.Vector3(-0.72, 0.92, 0.95),
                new THREE.Vector3(-0.95, 0.35, 1.22),
                new THREE.Vector3(-0.82, -1.15, 1.56),
                new THREE.Vector3(-0.65, -1.78, 2.02),
            ],
            [
                new THREE.Vector3(0.45, 0.32, 0.92),
                new THREE.Vector3(0.78, -0.18, 1.18),
                new THREE.Vector3(0.85, -1.18, 1.56),
                new THREE.Vector3(0.65, -1.78, 2.02),
            ],
        ];
        coolingRoutes.forEach((pts) => {
            const c = new THREE.CatmullRomCurve3(pts);
            hoseGroup.add(new THREE.Mesh(new THREE.TubeGeometry(c, 28, 0.072, 14, false), blackRubberMat));
            // Abraçadeira metálica inox na conexão da mangueira preta
            const clampPos = c.getPoint(0.06);
            const clamp = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.018, 10, 20), chromeMat);
            clamp.position.copy(clampPos);
            hoseGroup.add(clamp);
        });

        registerPart(hoseGroup, 'mangueiras', new THREE.Vector3(0, -0.45, 2.05));

        // =========================================================================
        // 5. ARAME / FIO DE AÇO NO EIXO CENTRAL DE LAMINAÇÃO
        // =========================================================================
        const wireMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0284c7,
            emissiveIntensity: 0.45,
            metalness: 0.92,
            roughness: 0.16,
        });
        const wireMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.046, 7.8, 18), wireMat);
        wireMesh.rotation.z = Math.PI / 2;
        scene.add(wireMesh);

        // Raycaster para clique nas peças 3D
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
        const initialResizeTimer = window.setTimeout(syncSize, 60);

        let rafId = 0;
        const clock = new THREE.Clock();

        const animate = () => {
            rafId = requestAnimationFrame(animate);
            const t = clock.getElapsedTime();

            explodeCurrentRef.current += (explodeTargetRef.current - explodeCurrentRef.current) * 0.12;
            rollClosureCurrentRef.current += (rollClosureTargetRef.current - rollClosureCurrentRef.current) * 0.14;
            const f = explodeCurrentRef.current;
            const closureOffset = (0.5 - rollClosureCurrentRef.current) * 0.18;

            const sel = selectedGroupRef.current;
            const isolate = isolateSelectedRef.current && Boolean(sel);
            const lowSet = lowStockRef.current;
            const pulse = (Math.sin(t * 5) + 1) * 0.5;

            for (const p of parts) {
                p.object.position.copy(p.basePos).addScaledVector(p.explodeOffset, f);
                if (p.radialDir) {
                    p.object.position.addScaledVector(p.radialDir, closureOffset);
                }

                const isSelected = sel === p.groupId;
                const isLow = lowSet.has(p.groupId);
                p.object.visible = !isolate || isSelected;

                for (const m of p.meshes) {
                    const mat = m.material as THREE.MeshStandardMaterial;
                    if (!mat || !mat.emissive) continue;
                    if (isSelected && !isolate) {
                        mat.emissive.setHex(0x0ea5e9);
                        mat.emissiveIntensity = 0.42 + pulse * 0.2;
                    } else if (isLow && !isolate) {
                        mat.emissive.setHex(0xef4444);
                        mat.emissiveIntensity = 0.14 + pulse * 0.35;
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
            brushedTex.dispose();
            braidedTex.dispose();
            counterTex.dispose();
            nameplateTex.dispose();
            controls.dispose();
            renderer.dispose();
        };
    }, []);

    return (
        <div className="relative w-full h-full min-h-[380px] rounded-xl overflow-hidden bg-[#0c1526] border border-slate-700">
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
