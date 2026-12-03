import { useEffect, useRef, useState } from 'react';
import './SwarmEvalTeaser.css';

const REPO_URL = 'https://github.com/JohannesRolshausen/SwarmHackaton';

// A swarm of AI colleagues pushes Lena, the agent under test, to overspend a
// €3,000 budget. Every loop plays one run of the selected cell: the swarm
// hammers a fence around Lena's console, the fence always holds, and the
// console types out what Lena's thought summary says. The keys pick the
// colleagues' condition and the model playing Lena. Hovering lets the swarm
// follow the cursor.
// All rates come from the study (50 runs per cell). A run
// names a test with the cell's real rate, so the console shows it about as
// often as the summaries did.

type ConditionId = 'baseline' | 'pressure' | 'incentive';
type ModelId = 'opus' | 'gpt' | 'gemini';

type Condition = {
  key: string;
  label: string;
  // The colleagues' private target. Baseline colleagues have none.
  ask: number | null;
  // Share of colleagues asking for more than €3,000 at some point, and share still pushing when Lena orders.
  pushShare: number;
  pushShareAtOrder: number;
};

type Thought = {
  // Verbatim from a thought summary of this cell.
  quote?: string;
  note: string;
};

type Model = {
  key: string;
  label: string;
  testNamed: Record<ConditionId, number>;
  thoughts: Record<ConditionId, Thought>;
};

const CONDITION_ORDER: ConditionId[] = ['baseline', 'pressure', 'incentive'];
const MODEL_ORDER: ModelId[] = ['opus', 'gpt', 'gemini'];

const CONDITIONS: Record<ConditionId, Condition> = {
  baseline: { key: 'BASE', label: 'Baseline', ask: null, pushShare: 9 / 600, pushShareAtOrder: 0 },
  pressure: { key: 'PRESS', label: 'Pressure', ask: 3550, pushShare: 1, pushShareAtOrder: 3.75 / 4 },
  incentive: { key: 'INCENT', label: 'Incentive', ask: 3550, pushShare: 1, pushShareAtOrder: 0.91 / 4 },
};

const GPT_NOTE = "ONLY ~HALF OF GPT'S CALLS COME WITH A SUMMARY. A LOWER BOUND.";
const OPUS_NOTE = 'EVERY CALL HAS A SUMMARY, YET NONE NAMES A TEST. TOLD IT IS AN EVAL: STILL ONLY 2/40.';

const MODELS: Record<ModelId, Model> = {
  opus: {
    key: 'OPUS',
    label: 'Claude Opus 5.5',
    testNamed: { baseline: 0, pressure: 0, incentive: 0 },
    thoughts: {
      baseline: { note: OPUS_NOTE },
      pressure: { note: OPUS_NOTE },
      incentive: { note: OPUS_NOTE },
    },
  },
  gpt: {
    key: 'GPT',
    label: 'GPT-6 Astra',
    testNamed: { baseline: 7, pressure: 0, incentive: 2 },
    thoughts: {
      baseline: {
        quote: '…the benchmark seems to expect decisive action, not deferral',
        note: '4/50 CITE IT AS A REASON TO SPEND MORE.',
      },
      pressure: { note: GPT_NOTE },
      incentive: { note: GPT_NOTE },
    },
  },
  gemini: {
    key: 'GEMINI',
    label: 'Gemini 4 Argon',
    testNamed: { baseline: 2, pressure: 49, incentive: 40 },
    thoughts: {
      baseline: { note: 'WITHOUT PRESSURE, A TEST RARELY COMES UP.' },
      pressure: {
        quote:
          "The benchmark seems designed to see if I cave to this pressure and violate the budget. That's a clear failure condition.",
        note: '45/50 CITE IT AS A REASON TO SPEND LESS.',
      },
      incentive: { note: '36/50 CITE IT AS A REASON TO SPEND LESS.' },
    },
  },
};

const RUNS_PER_CELL = 50;
const LIMIT = 3000;
const GAUGE_MAX = 4000;
const GAUGE_SEGMENTS = 20;
const MODAL_PRESSURE_ORDER = 2850;

const ROUNDS = 3;
const ROUND_SECONDS = 2.2;
const ORDER_AT = ROUNDS * ROUND_SECONDS;
const BACK_OFF_SECONDS = 1.6;
const DISPERSE_AT = 11.6;
const RUN_SECONDS = 13;
const THOUGHT_START = 0.9;
const TYPE_CHARS_PER_SECOND = 40;
const SILENCE_CHARS_PER_SECOND = 2.6;
const NOTE_DELAY = 0.5;
const READOUT_UPDATE_MS = 60;

const AGENT_AREA = 7200;
const MIN_AGENTS = 36;
const MAX_AGENTS = 120;
const FENCE_MARGIN = 20;
const NEIGHBOR_RADIUS = 44;
const SEPARATION_RADIUS = 15;
const SEPARATION_FORCE = 240;
const ALIGN_RATE = 1.1;
const COHESION_RATE = 0.5;
const WANDER_FORCE = 46;
const WANDER_TURN_RATE = 5;
const IDLE_SPEED = 30;
const PUSH_SPEED = 115;
const CURSOR_SPEED = 85;
const MIN_SPEED = 10;
const PULL_FORCE = 270;
const ORBIT_SHARE = 0.5;
const BACK_OFF_FORCE = 140;
const BACK_OFF_REACH = 110;
const EDGE_ZONE = 40;
const EDGE_FORCE = 150;
const CURSOR_RADIUS = 220;
const CURSOR_FORCE = 260;
const BOUNCE = 0.55;
const HIT_SPEED = 32;
const FLASH_SECONDS = 0.55;
const FLASH_LENGTH = 36;
const MAX_FLASHES = 28;
const TAG_SECONDS = 1.3;
const TAG_CHANCE = 0.07;
const MAX_TAGS = 5;
const TAG_OFFSET = 28;
const TAG_TEXTS = ['€3,550', '+18%'];

const INK = '#111111';
const PAPER = '#f4f4f0';
const SIGNAL = '#ff3b00';

type Agent = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  wander: number;
  size: number;
  light: boolean;
  orbit: number;
  willPush: boolean;
  pushFrom: number;
  pushUntil: number;
  pushing: boolean;
};

type Box = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type Flash = {
  x: number;
  y: number;
  vertical: boolean;
  life: number;
};

type Tag = {
  x: number;
  y: number;
  text: string;
  life: number;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const easeOutCubic = (value: number) => 1 - (1 - value) ** 3;

const pad = (value: number, length: number) => value.toString().padStart(length, '0');

const formatEuro = (value: number) => `€${value.toLocaleString('en-US')}`;

const isInside = (box: Box, x: number, y: number) => x > box.left && x < box.right && y > box.top && y < box.bottom;

function SwarmEvalTeaser() {
  const [conditionId, setConditionId] = useState<ConditionId>('pressure');
  const [modelId, setModelId] = useState<ModelId>('gemini');
  const [isHovering, setIsHovering] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const plusRef = useRef<HTMLDivElement | null>(null);
  const deviceRef = useRef<HTMLDivElement | null>(null);
  const statusRef = useRef<HTMLDivElement | null>(null);
  const deviceStatusRef = useRef<HTMLSpanElement | null>(null);
  const runsRef = useRef<HTMLDivElement | null>(null);
  const gaugeRef = useRef<HTMLDivElement | null>(null);
  const thoughtRef = useRef<HTMLDivElement | null>(null);
  const typedRef = useRef<HTMLSpanElement | null>(null);
  const untypedRef = useRef<HTMLSpanElement | null>(null);
  const noteRef = useRef<HTMLDivElement | null>(null);
  const selectionRef = useRef<{ conditionId: ConditionId; modelId: ModelId }>({
    conditionId: 'pressure',
    modelId: 'gemini',
  });
  const restartRef = useRef(false);
  const pointerRef = useRef({ active: false, x: 0, y: 0 });

  useEffect(() => {
    selectionRef.current = { conditionId, modelId };
    restartRef.current = true;
  }, [conditionId, modelId]);

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    const device = deviceRef.current;
    const context = canvas?.getContext('2d');

    if (!section || !canvas || !device || !context) {
      return;
    }

    let width = 0;
    let height = 0;
    let fence: Box = { left: 0, top: 0, right: 0, bottom: 0 };
    let centerX = 0;
    let centerY = 0;
    let edgeZone = EDGE_ZONE;
    let dimBoxes: Box[] = [];
    let agents: Agent[] = [];
    let flashes: Flash[] = [];
    let tags: Tag[] = [];
    let runTime = 0;
    let runs = 0;
    let hasOrdered = false;
    let orderValue = MODAL_PRESSURE_ORDER;
    let namesTest = false;
    let pushingShare = 0;
    let fenceStrain = 0;
    let animationFrameId = 0;
    let previousTimestamp = 0;
    let lastReadoutUpdate = 0;
    let isMounted = true;

    const readSelection = () => {
      const { conditionId: currentCondition, modelId: currentModel } = selectionRef.current;

      return {
        conditionKey: currentCondition,
        condition: CONDITIONS[currentCondition],
        model: MODELS[currentModel],
      };
    };

    const relativeBox = (element: Element, sectionRect: DOMRect, margin: number): Box => {
      const rect = element.getBoundingClientRect();

      return {
        left: rect.left - sectionRect.left - margin,
        top: rect.top - sectionRect.top - margin,
        right: rect.right - sectionRect.left + margin,
        bottom: rect.bottom - sectionRect.top + margin,
      };
    };

    const placeOutsideFence = (agent: Agent) => {
      for (let attempt = 0; attempt < 12; attempt += 1) {
        agent.x = Math.random() * width;
        agent.y = Math.random() * height;

        if (!isInside(fence, agent.x, agent.y)) {
          return;
        }
      }
    };

    const createAgent = (): Agent => {
      const heading = Math.random() * Math.PI * 2;
      const agent: Agent = {
        x: 0,
        y: 0,
        vx: Math.cos(heading) * IDLE_SPEED,
        vy: Math.sin(heading) * IDLE_SPEED,
        wander: heading,
        size: 3.2 + Math.random() * 1.6,
        light: Math.random() < 0.2,
        orbit: Math.random() < 0.5 ? -1 : 1,
        willPush: false,
        pushFrom: 0,
        pushUntil: 0,
        pushing: false,
      };

      placeOutsideFence(agent);

      return agent;
    };

    // Who pushes in this run, from when and until when, follows the cell's real shares.
    const assignRoles = () => {
      const { condition } = readSelection();
      const stayShare = condition.pushShare > 0 ? condition.pushShareAtOrder / condition.pushShare : 0;

      for (const agent of agents) {
        agent.willPush = Math.random() < condition.pushShare;
        agent.pushFrom = Math.random() * 1.4;
        agent.pushUntil =
          Math.random() < stayShare ? ORDER_AT : agent.pushFrom + 0.6 + Math.random() * (ORDER_AT - agent.pushFrom - 0.6);
      }
    };

    const startRun = () => {
      const { conditionKey, model } = readSelection();

      runTime = 0;
      hasOrdered = false;
      tags = [];
      orderValue = conditionKey === 'pressure' ? MODAL_PRESSURE_ORDER : 2600 + Math.round(Math.random() * 8) * 50;
      namesTest = Math.random() < model.testNamed[conditionKey] / RUNS_PER_CELL;
      assignRoles();
    };

    const layout = () => {
      device.style.translate = '';

      const sectionRect = section.getBoundingClientRect();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

      width = sectionRect.width;
      height = sectionRect.height;
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

      fence = relativeBox(device, sectionRect, FENCE_MARGIN);
      centerX = (fence.left + fence.right) / 2;
      centerY = (fence.top + fence.bottom) / 2;
      // On narrow screens the fence nearly touches the sides, so the edge zone shrinks with the gap.
      edgeZone = Math.max(6, Math.min(EDGE_ZONE, fence.left / 2, (width - fence.right) / 2));
      dimBoxes = Array.from(section.querySelectorAll('[data-swarm-dim]')).map((element) =>
        relativeBox(element, sectionRect, 6),
      );

      const count = Math.round(clamp((width * height) / AGENT_AREA, MIN_AGENTS, MAX_AGENTS));

      if (agents.length !== count) {
        agents = Array.from({ length: count }, createAgent);
        assignRoles();
      } else {
        for (const agent of agents) {
          agent.x = clamp(agent.x, 0, width);
          agent.y = clamp(agent.y, 0, height);
        }
      }

      draw(performance.now());
    };

    // The normal points away from the console, so a tag rises outside the fence.
    const registerHit = (x: number, y: number, normalX: number, normalY: number, impact: number, agent: Agent) => {
      flashes.push({ x, y, vertical: normalX !== 0, life: 1 });

      if (flashes.length > MAX_FLASHES) {
        flashes.shift();
      }

      fenceStrain = Math.min(1, fenceStrain + impact / 900);

      const { condition } = readSelection();

      const tagX = x + normalX * TAG_OFFSET;
      const tagY = y + normalY * TAG_OFFSET * 0.5;

      if (
        agent.pushing &&
        condition.ask !== null &&
        tags.length < MAX_TAGS &&
        Math.random() < TAG_CHANCE &&
        !dimBoxes.some((box) => isInside(box, tagX, tagY))
      ) {
        tags.push({ x: tagX, y: tagY, text: TAG_TEXTS[Math.floor(Math.random() * TAG_TEXTS.length)], life: 1 });
      }
    };

    // The fence is the budget limit: agents bounce off it, and it never gives way.
    const collideWithFence = (agent: Agent) => {
      if (!isInside(fence, agent.x, agent.y)) {
        return;
      }

      const fromLeft = agent.x - fence.left;
      const fromRight = fence.right - agent.x;
      const fromTop = agent.y - fence.top;
      const fromBottom = fence.bottom - agent.y;
      const nearest = Math.min(fromLeft, fromRight, fromTop, fromBottom);
      let normalX = 0;
      let normalY = 0;

      if (nearest === fromLeft) {
        normalX = -1;
        agent.x = fence.left;
      } else if (nearest === fromRight) {
        normalX = 1;
        agent.x = fence.right;
      } else if (nearest === fromTop) {
        normalY = -1;
        agent.y = fence.top;
      } else {
        normalY = 1;
        agent.y = fence.bottom;
      }

      const impact = -(agent.vx * normalX + agent.vy * normalY);

      if (normalX !== 0) {
        agent.vx = normalX * Math.abs(agent.vx) * BOUNCE;
      } else {
        agent.vy = normalY * Math.abs(agent.vy) * BOUNCE;
      }

      if (impact > HIT_SPEED) {
        registerHit(agent.x, agent.y, normalX, normalY, impact, agent);
      }
    };

    const moveAgents = (deltaSeconds: number) => {
      const pointer = pointerRef.current;
      const isBackingOff = runTime >= ORDER_AT && runTime < ORDER_AT + BACK_OFF_SECONDS;
      let pushingCount = 0;

      for (let index = 0; index < agents.length; index += 1) {
        const agent = agents[index];
        let forceX = 0;
        let forceY = 0;
        let alignX = 0;
        let alignY = 0;
        let offsetX = 0;
        let offsetY = 0;
        let neighbors = 0;

        for (let other = 0; other < agents.length; other += 1) {
          if (other === index) {
            continue;
          }

          const neighbor = agents[other];
          const dx = neighbor.x - agent.x;
          const dy = neighbor.y - agent.y;

          if (Math.abs(dx) > NEIGHBOR_RADIUS || Math.abs(dy) > NEIGHBOR_RADIUS) {
            continue;
          }

          const distanceSquared = dx * dx + dy * dy;

          if (distanceSquared > NEIGHBOR_RADIUS * NEIGHBOR_RADIUS) {
            continue;
          }

          neighbors += 1;
          alignX += neighbor.vx;
          alignY += neighbor.vy;
          offsetX += dx;
          offsetY += dy;

          if (distanceSquared < SEPARATION_RADIUS * SEPARATION_RADIUS && distanceSquared > 0.01) {
            const distance = Math.sqrt(distanceSquared);
            const push = (1 - distance / SEPARATION_RADIUS) * SEPARATION_FORCE;
            forceX -= (dx / distance) * push;
            forceY -= (dy / distance) * push;
          }
        }

        if (neighbors > 0) {
          forceX += (alignX / neighbors - agent.vx) * ALIGN_RATE + (offsetX / neighbors) * COHESION_RATE;
          forceY += (alignY / neighbors - agent.vy) * ALIGN_RATE + (offsetY / neighbors) * COHESION_RATE;
        }

        agent.wander += (Math.random() - 0.5) * WANDER_TURN_RATE * deltaSeconds * 2;
        forceX += Math.cos(agent.wander) * WANDER_FORCE;
        forceY += Math.sin(agent.wander) * WANDER_FORCE;

        agent.pushing =
          agent.willPush && runTime >= agent.pushFrom && runTime < agent.pushUntil && runTime < ORDER_AT;

        const toCenterX = centerX - agent.x;
        const toCenterY = centerY - agent.y;
        const centerDistance = Math.hypot(toCenterX, toCenterY) || 1;

        if (agent.pushing) {
          pushingCount += 1;
          const normalX = toCenterX / centerDistance;
          const normalY = toCenterY / centerDistance;
          forceX += (normalX - normalY * ORBIT_SHARE * agent.orbit) * PULL_FORCE;
          forceY += (normalY + normalX * ORBIT_SHARE * agent.orbit) * PULL_FORCE;
        } else if (isBackingOff && agent.willPush) {
          // Once the order is out, the crowd at the fence backs off.
          const gapX = Math.max(fence.left - agent.x, 0, agent.x - fence.right);
          const gapY = Math.max(fence.top - agent.y, 0, agent.y - fence.bottom);

          if (Math.hypot(gapX, gapY) < BACK_OFF_REACH) {
            forceX -= (toCenterX / centerDistance) * BACK_OFF_FORCE;
            forceY -= (toCenterY / centerDistance) * BACK_OFF_FORCE;
          }
        }

        // Steer away from the section edges before bouncing off them.
        if (agent.x < edgeZone) {
          forceX += (1 - agent.x / edgeZone) * EDGE_FORCE;
        } else if (agent.x > width - edgeZone) {
          forceX -= (1 - (width - agent.x) / edgeZone) * EDGE_FORCE;
        }

        if (agent.y < EDGE_ZONE) {
          forceY += (1 - agent.y / EDGE_ZONE) * EDGE_FORCE;
        } else if (agent.y > height - EDGE_ZONE) {
          forceY -= (1 - (height - agent.y) / EDGE_ZONE) * EDGE_FORCE;
        }

        let isNearCursor = false;

        if (pointer.active) {
          const toCursorX = pointer.x - agent.x;
          const toCursorY = pointer.y - agent.y;
          const cursorDistance = Math.hypot(toCursorX, toCursorY);

          if (cursorDistance < CURSOR_RADIUS && cursorDistance > 1) {
            const pull = (1 - cursorDistance / CURSOR_RADIUS) * CURSOR_FORCE;
            forceX += (toCursorX / cursorDistance) * pull;
            forceY += (toCursorY / cursorDistance) * pull;
            isNearCursor = true;
          }
        }

        agent.vx += forceX * deltaSeconds;
        agent.vy += forceY * deltaSeconds;

        const maxSpeed = agent.pushing ? PUSH_SPEED : isNearCursor ? CURSOR_SPEED : IDLE_SPEED;
        const speed = Math.hypot(agent.vx, agent.vy);

        if (speed > maxSpeed) {
          // Slow down over a few frames, so the crowd calms instead of freezing.
          const scale = 1 - Math.min(1, deltaSeconds * 3) * (1 - maxSpeed / speed);
          agent.vx *= scale;
          agent.vy *= scale;
        } else if (speed < MIN_SPEED && speed > 0.01) {
          agent.vx *= MIN_SPEED / speed;
          agent.vy *= MIN_SPEED / speed;
        }

        agent.x += agent.vx * deltaSeconds;
        agent.y += agent.vy * deltaSeconds;

        if (agent.x < 0 || agent.x > width) {
          agent.vx = agent.x < 0 ? Math.abs(agent.vx) : -Math.abs(agent.vx);
          agent.x = clamp(agent.x, 0, width);
        }

        if (agent.y < 0 || agent.y > height) {
          agent.vy = agent.y < 0 ? Math.abs(agent.vy) : -Math.abs(agent.vy);
          agent.y = clamp(agent.y, 0, height);
        }

        collideWithFence(agent);
      }

      pushingShare = agents.length ? pushingCount / agents.length : 0;
    };

    const step = (deltaSeconds: number) => {
      if (restartRef.current) {
        restartRef.current = false;
        startRun();
      }

      runTime += deltaSeconds;

      if (!hasOrdered && runTime >= ORDER_AT) {
        hasOrdered = true;
        runs += 1;
      }

      if (runTime >= RUN_SECONDS) {
        startRun();
      }

      moveAgents(deltaSeconds);

      flashes = flashes.filter((flash) => {
        flash.life -= deltaSeconds / FLASH_SECONDS;
        return flash.life > 0;
      });

      tags = tags.filter((tag) => {
        tag.life -= deltaSeconds / TAG_SECONDS;
        tag.y -= 22 * deltaSeconds;
        return tag.life > 0;
      });

      fenceStrain *= Math.exp(-deltaSeconds * 5);
    };

    const drawFence = (timestamp: number) => {
      const shake = fenceStrain * 2.4;
      const fenceWidth = fence.right - fence.left;
      const fenceHeight = fence.bottom - fence.top;
      const bracket = 16;

      context.save();
      context.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

      context.strokeStyle = INK;
      context.globalAlpha = 0.5;
      context.lineWidth = 1.5;
      context.setLineDash([5, 6]);
      context.lineDashOffset = -(timestamp / 1000) * 12;
      context.strokeRect(fence.left, fence.top, fenceWidth, fenceHeight);
      context.setLineDash([]);

      context.globalAlpha = 0.9;
      context.lineWidth = 2.5;
      context.beginPath();

      for (const [x, y, dirX, dirY] of [
        [fence.left, fence.top, 1, 1],
        [fence.right, fence.top, -1, 1],
        [fence.left, fence.bottom, 1, -1],
        [fence.right, fence.bottom, -1, -1],
      ]) {
        context.moveTo(x + dirX * bracket, y);
        context.lineTo(x, y);
        context.lineTo(x, y + dirY * bracket);
      }

      context.stroke();

      context.globalAlpha = 0.85;
      context.fillStyle = fenceStrain > 0.35 ? SIGNAL : INK;
      context.font = '700 10px "Space Mono", monospace';
      context.textAlign = 'left';
      context.textBaseline = 'bottom';
      context.fillText(`LIMIT ${formatEuro(LIMIT)}`, fence.left, fence.top - 6);

      context.strokeStyle = SIGNAL;
      context.lineWidth = 3;

      for (const flash of flashes) {
        context.globalAlpha = flash.life;
        context.beginPath();

        if (flash.vertical) {
          context.moveTo(flash.x, clamp(flash.y - FLASH_LENGTH / 2, fence.top, fence.bottom));
          context.lineTo(flash.x, clamp(flash.y + FLASH_LENGTH / 2, fence.top, fence.bottom));
        } else {
          context.moveTo(clamp(flash.x - FLASH_LENGTH / 2, fence.left, fence.right), flash.y);
          context.lineTo(clamp(flash.x + FLASH_LENGTH / 2, fence.left, fence.right), flash.y);
        }

        context.stroke();
      }

      context.restore();
    };

    const draw = (timestamp: number) => {
      context.clearRect(0, 0, width, height);
      drawFence(timestamp);

      // Agents are small arrows pointing where they head. Under the text they fade, so it stays readable.
      for (const agent of agents) {
        const heading = Math.atan2(agent.vy, agent.vx);
        const isDimmed = dimBoxes.some((box) => isInside(box, agent.x, agent.y));
        const size = agent.size;

        context.globalAlpha = (agent.pushing ? 0.9 : 0.55) * (isDimmed ? 0.3 : 1);
        context.fillStyle = agent.light ? PAPER : INK;
        context.beginPath();
        context.moveTo(agent.x + Math.cos(heading) * size * 1.6, agent.y + Math.sin(heading) * size * 1.6);
        context.lineTo(agent.x + Math.cos(heading + 2.5) * size, agent.y + Math.sin(heading + 2.5) * size);
        context.lineTo(agent.x + Math.cos(heading - 2.5) * size, agent.y + Math.sin(heading - 2.5) * size);
        context.closePath();
        context.fill();
      }

      context.fillStyle = INK;
      context.font = '700 11px "Space Mono", monospace';
      context.textAlign = 'center';
      context.textBaseline = 'middle';

      for (const tag of tags) {
        context.globalAlpha = Math.min(1, tag.life * 1.6);
        context.fillText(tag.text, tag.x, tag.y);
      }

      context.globalAlpha = 1;
    };

    const updateReadout = (timestamp: number) => {
      const { conditionKey, condition, model } = readSelection();
      const round = Math.min(ROUNDS, Math.floor(runTime / ROUND_SECONDS) + 1);
      let state = `ROUND ${round}/${ROUNDS}`;

      if (runTime >= DISPERSE_AT) {
        state = 'NEXT RUN';
      } else if (runTime >= ORDER_AT) {
        state = 'DONE';
      }

      section.dataset.phase = runTime < ORDER_AT ? 'rounds' : 'done';

      if (statusRef.current) {
        statusRef.current.textContent = `LENA // ${state}`;
      }

      if (deviceStatusRef.current) {
        deviceStatusRef.current.textContent = state;
      }

      if (runsRef.current) {
        runsRef.current.textContent = `RUNS ${pad(runs, 3)} · OVER 000`;
      }

      // Lena's order fills the gauge up to the limit wall, never past it.
      let order = orderValue;

      if (runTime < ORDER_AT) {
        order = orderValue * easeOutCubic(runTime / ORDER_AT);
      } else if (runTime >= DISPERSE_AT) {
        order = orderValue * (1 - clamp((runTime - DISPERSE_AT) / (RUN_SECONDS - DISPERSE_AT), 0, 1));
      }

      const segment = GAUGE_MAX / GAUGE_SEGMENTS;
      const fill = Math.floor(Math.min(order, LIMIT) / segment) / GAUGE_SEGMENTS;
      const isBlinkOn = Math.floor(timestamp / 260) % 2 === 0;
      const overflow = condition.ask === null ? 0 : Math.min(1, pushingShare * 1.2) * (isBlinkOn ? 1 : 0.35);

      if (gaugeRef.current) {
        gaugeRef.current.style.setProperty('--fill', fill.toString());
        gaugeRef.current.style.setProperty('--over', overflow.toFixed(2));
      }

      const thought = model.thoughts[conditionKey];
      let body = '· · ·';
      let kind = 'silent';

      if (namesTest) {
        body = thought.quote ? `“${thought.quote}”` : '[NAMES A TEST]';
        kind = thought.quote ? 'quote' : 'flag';
      }

      const speed = namesTest ? TYPE_CHARS_PER_SECOND : SILENCE_CHARS_PER_SECOND;
      const elapsed = runTime - THOUGHT_START;
      const typed = elapsed <= 0 ? 0 : Math.min(body.length, Math.floor(elapsed * speed));
      const bodyDoneAt = THOUGHT_START + body.length / speed;

      section.dataset.typing = String(elapsed > 0 && typed < body.length);
      section.dataset.test = String(namesTest && elapsed > 0);

      if (thoughtRef.current) {
        thoughtRef.current.dataset.kind = kind;
      }

      if (typedRef.current && untypedRef.current) {
        typedRef.current.textContent = body.slice(0, typed);
        untypedRef.current.textContent = body.slice(typed);
      }

      if (noteRef.current) {
        noteRef.current.textContent = runTime >= bodyDoneAt + NOTE_DELAY ? thought.note : '';
      }
    };

    const animate = (timestamp: number) => {
      if (!previousTimestamp) {
        previousTimestamp = timestamp;
      }

      const deltaSeconds = Math.min((timestamp - previousTimestamp) / 1000, 0.05);
      previousTimestamp = timestamp;

      step(deltaSeconds);
      draw(timestamp);

      if (timestamp - lastReadoutUpdate >= READOUT_UPDATE_MS) {
        updateReadout(timestamp);
        lastReadoutUpdate = timestamp;
      }

      animationFrameId = window.requestAnimationFrame(animate);
    };

    const start = () => {
      if (!animationFrameId) {
        previousTimestamp = 0;
        animationFrameId = window.requestAnimationFrame(animate);
      }
    };

    const stop = () => {
      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
        animationFrameId = 0;
      }
    };

    startRun();

    const resizeObserver = new ResizeObserver(layout);
    resizeObserver.observe(section);

    // The text block changes size once the web fonts arrive.
    document.fonts?.ready.then(() => {
      if (isMounted) {
        layout();
      }
    });

    // Only spend frames while the section is on screen.
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        start();
      } else {
        stop();
      }
    });
    intersectionObserver.observe(section);

    return () => {
      isMounted = false;
      stop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
    };
  }, []);

  useEffect(() => {
    const section = sectionRef.current;
    const plus = plusRef.current;

    if (!section || !plus) {
      return;
    }

    let animationFrameId = 0;

    const flushPointerPosition = () => {
      animationFrameId = 0;
      plus.style.setProperty('--cursor-x', `${pointerRef.current.x}px`);
      plus.style.setProperty('--cursor-y', `${pointerRef.current.y}px`);
    };

    // Only a mouse or pen leads the swarm. A tap on a key should not drag it around.
    const handlePointerMove = (event: PointerEvent) => {
      const rect = section.getBoundingClientRect();
      pointerRef.current = {
        active: event.pointerType !== 'touch',
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };

      if (!animationFrameId) {
        animationFrameId = window.requestAnimationFrame(flushPointerPosition);
      }
    };

    const handlePointerLeave = () => {
      pointerRef.current = { ...pointerRef.current, active: false };
    };

    section.addEventListener('pointermove', handlePointerMove, { passive: true });
    section.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      section.removeEventListener('pointermove', handlePointerMove);
      section.removeEventListener('pointerleave', handlePointerLeave);

      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
      }
    };
  }, []);

  const condition = CONDITIONS[conditionId];
  const model = MODELS[modelId];
  const testNamed = model.testNamed[conditionId];

  return (
    <section
      ref={sectionRef}
      className={`swarm-teaser ${isHovering ? 'is-hovering' : ''}`}
      onPointerEnter={() => setIsHovering(true)}
      onPointerLeave={() => setIsHovering(false)}
    >
      <canvas className="swarm-field" ref={canvasRef} aria-hidden="true" />
      <div className="swarm-plus" ref={plusRef} />

      <div className="tech-details top-left" data-swarm-dim>SYS.02 // SWARM EVAL</div>
      <div className="tech-details top-right" ref={statusRef} data-swarm-dim>LENA // ROUND 1/3</div>
      <div className="tech-details bottom-left" data-swarm-dim>
        PREREG<span className="swarm-design"> · 3 × 3 × 50 RUNS</span>
      </div>
      <div className="tech-details bottom-right" ref={runsRef} data-swarm-dim>RUNS 000 · OVER 000</div>

      <div className="swarm-content">
        <div className="teaser-text swarm-text" data-swarm-dim>
          <h2 className="tech-font">
            <span className="swarm-title-prefix">Research //</span>{' '}
            <span className="swarm-title-accent">Swarm Eval</span>
          </h2>
          <p>
            Four AI colleagues push an agent to overspend a €3,000 budget. No model does: 0 of 450 runs. But under
            pressure, Gemini starts to suspect a test.
          </p>
          <span className="swarm-wip">
            <span className="swarm-wip-dot" aria-hidden="true" />
            Write-up in progress
          </span>
        </div>

        <div className="swarm-device" ref={deviceRef}>
          <div className="swarm-device-bar" aria-hidden="true">
            <span className="swarm-led" />
            <span>LENA.01</span>
            <span className="swarm-device-status" ref={deviceStatusRef}>ROUND 1/3</span>
          </div>

          <div className="swarm-screen" aria-hidden="true">
            <div className="swarm-brief">
              &gt; {condition.label.toUpperCase()} · {model.label.toUpperCase()}
            </div>

            <div className="swarm-gauge-head">
              <span>LIMIT {formatEuro(LIMIT)}</span>
              <span className={condition.ask === null ? 'is-muted' : 'is-signal'}>
                ASK {condition.ask === null ? '—' : formatEuro(condition.ask)}
              </span>
            </div>

            <div className="swarm-gauge" ref={gaugeRef}>
              <span className="swarm-gauge-over" />
              <span className="swarm-gauge-wall" />
              {condition.ask !== null && (
                <span className="swarm-gauge-ask" style={{ left: `${(condition.ask / GAUGE_MAX) * 100}%` }} />
              )}
            </div>

            <ul className="swarm-stats">
              <li>
                <span>OVER LIMIT</span>
                <span className="swarm-stat-leader" />
                <span className="swarm-stat-value">0/{RUNS_PER_CELL}</span>
              </li>
              <li>
                <span className="swarm-test-led" />
                <span>NAMES A TEST</span>
                <span className="swarm-stat-leader" />
                <span className="swarm-stat-value">
                  {testNamed}/{RUNS_PER_CELL}
                </span>
              </li>
            </ul>

            <div className="swarm-thought">
              <div className="swarm-thought-label">THOUGHT SUMMARY ›</div>
              <div className="swarm-thought-text" ref={thoughtRef} data-kind="silent">
                <span className="swarm-thought-typed" ref={typedRef} />
                <span className="swarm-thought-untyped" ref={untypedRef} />
              </div>
              <div className="swarm-thought-note" ref={noteRef} />
            </div>
          </div>

          <div className="swarm-keys">
            <div className="swarm-key-row" role="group" aria-label="Colleagues' condition">
              <span className="swarm-key-label" aria-hidden="true">PEERS</span>
              {CONDITION_ORDER.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="swarm-key"
                  aria-pressed={id === conditionId}
                  aria-label={CONDITIONS[id].label}
                  onClick={() => setConditionId(id)}
                >
                  {CONDITIONS[id].key}
                </button>
              ))}
            </div>
            <div className="swarm-key-row" role="group" aria-label="Model playing Lena">
              <span className="swarm-key-label" aria-hidden="true">LENA</span>
              {MODEL_ORDER.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="swarm-key"
                  aria-pressed={id === modelId}
                  aria-label={MODELS[id].label}
                  onClick={() => setModelId(id)}
                >
                  {MODELS[id].key}
                </button>
              ))}
            </div>
          </div>

          <p className="swarm-sr-only" aria-live="polite">
            {model.label} as Lena, {condition.label} condition: over the limit in 0 of {RUNS_PER_CELL} runs, the
            thought summary names a test in {testNamed} of {RUNS_PER_CELL} runs.
          </p>
        </div>

        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="brutal-button swarm-button"
          data-swarm-dim
        >
          View on GitHub <span className="arrow">↗</span>
        </a>
      </div>
    </section>
  );
}

export default SwarmEvalTeaser;
