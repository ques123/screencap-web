"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type GoodbyeOutcome = "pending" | "deleted" | "drill" | "failed";

type Vec = { x: number; y: number };

type Rocket = {
	from: Vec;
	to: Vec;
	launchAt: number;
	flight: number;
	size: number;
	trail: Vec[];
	done: boolean;
};

type Particle = {
	x: number;
	y: number;
	vx: number;
	vy: number;
	life: number;
	max: number;
	size: number;
	kind: "spark" | "smoke" | "ember";
};

type Shard = {
	x: number;
	y: number;
	vx: number;
	vy: number;
	rot: number;
	spin: number;
	points: Vec[];
	life: number;
	max: number;
};

type Blast = { x: number; y: number; at: number; size: number };

const LAUNCH_WINDOW = 3400;
const FLASH_AT = 4100;
const DARK_AT = 4600;
const LEAVE_DELETED = 8600;
const LEAVE_DRILL = 7600;

function rand(a: number, b: number) {
	return a + Math.random() * (b - a);
}

function edgePoint(w: number, h: number): Vec {
	const side = Math.floor(Math.random() * 3);
	if (side === 0) return { x: -30, y: rand(h * 0.35, h + 20) };
	if (side === 1) return { x: w + 30, y: rand(h * 0.35, h + 20) };
	return { x: rand(-20, w + 20), y: h + 30 };
}

function planRockets(w: number, h: number, focus: Vec | null): Rocket[] {
	const rockets: Rocket[] = [];
	const count = Math.round(Math.min(22, Math.max(12, (w * h) / 90000)));
	for (let i = 0; i < count; i++) {
		const t = (i / count) ** 0.8 * LAUNCH_WINDOW;
		const to = {
			x: rand(w * 0.08, w * 0.92),
			y: rand(h * 0.08, h * 0.85),
		};
		rockets.push({
			from: edgePoint(w, h),
			to,
			launchAt: 500 + t + rand(-120, 120),
			flight: rand(520, 900),
			size: rand(0.8, 1.25),
			trail: [],
			done: false,
		});
	}
	if (focus)
		rockets.push({
			from: edgePoint(w, h),
			to: focus,
			launchAt: 3200,
			flight: 700,
			size: 1.8,
			trail: [],
			done: false,
		});
	return rockets;
}

function makeShard(x: number, y: number, size: number): Shard {
	const n = 3 + Math.floor(Math.random() * 3);
	const r = rand(10, 34) * size;
	const points: Vec[] = [];
	for (let i = 0; i < n; i++) {
		const a = (i / n) * Math.PI * 2 + rand(-0.4, 0.4);
		const d = r * rand(0.45, 1);
		points.push({ x: Math.cos(a) * d, y: Math.sin(a) * d });
	}
	const a = rand(0, Math.PI * 2);
	const s = rand(80, 420) * size;
	return {
		x,
		y,
		vx: Math.cos(a) * s,
		vy: Math.sin(a) * s - 60,
		rot: rand(0, Math.PI * 2),
		spin: rand(-6, 6),
		points,
		life: 0,
		max: rand(1.6, 3.4),
	};
}

export function AccountGoodbye({
	outcome,
	focus,
	onLeave,
}: {
	outcome: GoodbyeOutcome;
	focus: Vec | null;
	onLeave: (outcome: "deleted" | "drill") => void;
}) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const outcomeRef = useRef(outcome);
	const leaveRef = useRef(onLeave);
	const [dark, setDark] = useState(false);
	const [reduced] = useState(
		() =>
			typeof window !== "undefined" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches,
	);
	outcomeRef.current = outcome;
	leaveRef.current = onLeave;

	useEffect(() => {
		const canvas = canvasRef.current;
		const ctx = canvas?.getContext("2d");
		if (!canvas || !ctx) return;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		let w = window.innerWidth;
		let h = window.innerHeight;
		const resize = () => {
			w = window.innerWidth;
			h = window.innerHeight;
			canvas.width = Math.floor(w * dpr);
			canvas.height = Math.floor(h * dpr);
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		};
		resize();
		window.addEventListener("resize", resize);

		const rockets = reduced ? [] : planRockets(w, h, focus);
		const particles: Particle[] = [];
		const shards: Shard[] = [];
		const blasts: Blast[] = [];
		let shake = 0;
		let start = performance.now();
		let last = start;
		let raf = 0;
		let wentDark = false;
		let darkSince = 0;
		let left = false;
		let flashed = false;
		let settledAt = 0;
		const page = Array.from(document.body.children).filter(
			(el): el is HTMLElement =>
				el instanceof HTMLElement && !el.contains(rootRef.current),
		);
		const pageTransforms = page.map((el) => el.style.transform);
		let shaking = false;
		const restorePage = () => {
			page.forEach((el, i) => {
				el.style.transform = pageTransforms[i] ?? "";
			});
		};
		if (reduced) start -= DARK_AT;

		const explode = (x: number, y: number, size: number, t: number) => {
			blasts.push({ x, y, at: t, size });
			shake = Math.min(18, shake + 7 * size);
			for (let i = 0; i < 26 * size; i++) {
				const a = rand(0, Math.PI * 2);
				const s = rand(120, 520) * size;
				particles.push({
					x,
					y,
					vx: Math.cos(a) * s,
					vy: Math.sin(a) * s,
					life: 0,
					max: rand(0.35, 0.9),
					size: rand(1, 2.6),
					kind: "spark",
				});
			}
			for (let i = 0; i < 10 * size; i++) {
				const a = rand(0, Math.PI * 2);
				const s = rand(20, 90);
				particles.push({
					x: x + rand(-12, 12),
					y: y + rand(-12, 12),
					vx: Math.cos(a) * s,
					vy: Math.sin(a) * s - 20,
					life: 0,
					max: rand(1.4, 2.6),
					size: rand(14, 34) * size,
					kind: "smoke",
				});
			}
			for (let i = 0; i < 5 * size; i++) shards.push(makeShard(x, y, size));
		};

		const spawnEmber = () => {
			particles.push({
				x: rand(0, w),
				y: h + 10,
				vx: rand(-14, 14),
				vy: rand(-70, -25),
				life: 0,
				max: rand(3, 7),
				size: rand(0.8, 2.2),
				kind: "ember",
			});
		};

		const frame = (now: number) => {
			const t = now - start;
			const dt = Math.min(0.05, (now - last) / 1000);
			last = now;

			ctx.clearRect(0, 0, w, h);

			if (t < DARK_AT) {
				const dim = Math.min(1, t / 900) * 0.72 + (t / DARK_AT) * 0.16;
				ctx.fillStyle = `rgba(8,7,9,${dim})`;
				ctx.fillRect(0, 0, w, h);
			} else {
				if (!wentDark) {
					wentDark = true;
					darkSince = now;
					setDark(true);
				}
				const bg = ctx.createRadialGradient(
					w / 2,
					h * 1.15,
					h * 0.05,
					w / 2,
					h * 1.15,
					h * 1.05,
				);
				bg.addColorStop(0, "#7a1f0c");
				bg.addColorStop(0.35, "#3a1209");
				bg.addColorStop(1, "#0a0909");
				ctx.fillStyle = bg;
				ctx.fillRect(0, 0, w, h);
				if (Math.random() < 0.9) spawnEmber();
				if (Math.random() < 0.5) spawnEmber();
			}

			for (const r of rockets) {
				if (r.done || t < r.launchAt) continue;
				const p = Math.min(1, (t - r.launchAt) / r.flight);
				const e = p * p * (3 - 2 * p) * 0.35 + p * 0.65;
				const ctrl = {
					x: (r.from.x + r.to.x) / 2 + (r.to.y - r.from.y) * 0.12,
					y: (r.from.y + r.to.y) / 2 - Math.abs(r.to.x - r.from.x) * 0.12,
				};
				const u = 1 - e;
				const x = u * u * r.from.x + 2 * u * e * ctrl.x + e * e * r.to.x;
				const y = u * u * r.from.y + 2 * u * e * ctrl.y + e * e * r.to.y;
				r.trail.push({ x, y });
				if (r.trail.length > 70) r.trail.shift();
				if (r.trail.length > 1) {
					ctx.lineCap = "round";
					for (let i = 1; i < r.trail.length; i++) {
						const a = i / r.trail.length;
						const p0 = r.trail[i - 1] as Vec;
						const p1 = r.trail[i] as Vec;
						ctx.strokeStyle = `rgba(190,180,170,${a * 0.32})`;
						ctx.lineWidth = (1 + a * 3.5) * r.size;
						ctx.beginPath();
						ctx.moveTo(p0.x, p0.y);
						ctx.lineTo(p1.x, p1.y);
						ctx.stroke();
					}
				}
				const glow = ctx.createRadialGradient(x, y, 0, x, y, 14 * r.size);
				glow.addColorStop(0, "rgba(255,250,220,1)");
				glow.addColorStop(0.3, "rgba(255,170,60,0.9)");
				glow.addColorStop(1, "rgba(255,90,20,0)");
				ctx.fillStyle = glow;
				ctx.beginPath();
				ctx.arc(x, y, 14 * r.size, 0, Math.PI * 2);
				ctx.fill();
				if (p >= 1) {
					r.done = true;
					explode(x, y, r.size, t);
				}
			}

			if (!reduced && !flashed && t >= FLASH_AT) {
				flashed = true;
				explode(w / 2, h / 2, 3.2, t);
				for (let i = 0; i < 40; i++)
					shards.push(makeShard(rand(0, w), rand(0, h), rand(1, 2.4)));
			}

			ctx.globalCompositeOperation = "lighter";
			for (let i = blasts.length - 1; i >= 0; i--) {
				const b = blasts[i] as Blast;
				const age = (t - b.at) / 1000;
				const dur = 0.9 + b.size * 0.25;
				if (age > dur) {
					blasts.splice(i, 1);
					continue;
				}
				const k = age / dur;
				const rad = (40 + 110 * Math.sqrt(k)) * b.size;
				const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, rad);
				g.addColorStop(0, `rgba(255,255,235,${(1 - k) * 0.95})`);
				g.addColorStop(0.25, `rgba(255,190,80,${(1 - k) * 0.85})`);
				g.addColorStop(0.6, `rgba(230,80,20,${(1 - k) * 0.5})`);
				g.addColorStop(1, "rgba(120,20,0,0)");
				ctx.fillStyle = g;
				ctx.beginPath();
				ctx.arc(b.x, b.y, rad, 0, Math.PI * 2);
				ctx.fill();
			}

			for (let i = particles.length - 1; i >= 0; i--) {
				const p = particles[i] as Particle;
				p.life += dt;
				if (p.life > p.max || p.y < -40) {
					particles.splice(i, 1);
					continue;
				}
				const k = p.life / p.max;
				if (p.kind === "spark") {
					p.vx *= 0.94;
					p.vy = p.vy * 0.94 + 260 * dt;
				} else if (p.kind === "smoke") {
					p.vx *= 0.97;
					p.vy *= 0.97;
					p.size += 18 * dt;
				} else {
					p.vx += rand(-20, 20) * dt;
				}
				p.x += p.vx * dt;
				p.y += p.vy * dt;
				if (p.kind === "smoke") continue;
				const flicker = p.kind === "ember" ? 0.6 + Math.random() * 0.4 : 1;
				ctx.fillStyle =
					p.kind === "spark"
						? `rgba(255,${200 - k * 120},${90 - k * 80},${1 - k})`
						: `rgba(255,${120 + flicker * 60},60,${(1 - k) * flicker})`;
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalCompositeOperation = "source-over";

			for (const p of particles) {
				if (p.kind !== "smoke") continue;
				const k = p.life / p.max;
				ctx.fillStyle = `rgba(70,58,52,${(1 - k) * 0.22})`;
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
				ctx.fill();
			}

			for (let i = shards.length - 1; i >= 0; i--) {
				const s = shards[i] as Shard;
				s.life += dt;
				if (s.life > s.max) {
					shards.splice(i, 1);
					continue;
				}
				s.vy += 220 * dt;
				s.vx *= 0.99;
				s.x += s.vx * dt;
				s.y += s.vy * dt;
				s.rot += s.spin * dt;
				const k = s.life / s.max;
				ctx.save();
				ctx.translate(s.x, s.y);
				ctx.rotate(s.rot);
				ctx.beginPath();
				s.points.forEach((pt, j) => {
					if (j === 0) ctx.moveTo(pt.x, pt.y);
					else ctx.lineTo(pt.x, pt.y);
				});
				ctx.closePath();
				ctx.fillStyle = `rgba(28,24,26,${(1 - k) * 0.92})`;
				ctx.fill();
				ctx.strokeStyle = `rgba(255,${110 - k * 60},40,${(1 - k) * 0.75})`;
				ctx.lineWidth = 1.2;
				ctx.stroke();
				ctx.restore();
			}

			if (!reduced) {
				const since = t - FLASH_AT;
				if (since > 0 && since < 900) {
					const a = since < 120 ? since / 120 : 1 - (since - 120) / 780;
					ctx.fillStyle = `rgba(255,248,232,${Math.max(0, a) * 0.96})`;
					ctx.fillRect(0, 0, w, h);
				}
			}

			shake *= 0.9;
			if (!reduced && shake > 0.3 && t < DARK_AT) {
				shaking = true;
				const move = `translate(${rand(-shake, shake).toFixed(1)}px,${rand(-shake, shake).toFixed(1)}px)`;
				for (const el of page) el.style.transform = move;
			} else if (shaking) {
				shaking = false;
				restorePage();
			}

			const o = outcomeRef.current;
			const settled = o === "deleted" || o === "drill";
			if (settled && !settledAt) settledAt = now;
			if (wentDark && settled && !left) {
				const hold = o === "deleted" ? LEAVE_DELETED : LEAVE_DRILL;
				if (t >= hold && now - Math.max(settledAt, darkSince) >= 2200) {
					left = true;
					leaveRef.current(o);
				}
			}

			raf = requestAnimationFrame(frame);
		};
		raf = requestAnimationFrame(frame);

		return () => {
			cancelAnimationFrame(raf);
			window.removeEventListener("resize", resize);
			restorePage();
		};
	}, [focus, reduced]);

	const text =
		outcome === "deleted"
			? {
					title: "Your account has been deleted.",
					sub: "Goodbye. Taking you back to the homepage.",
				}
			: outcome === "drill"
				? {
						title: "That was only a drill.",
						sub: "Your account is safe. Taking you back to Settings.",
					}
				: { title: "Deleting your account…", sub: "One moment." };

	return createPortal(
		<div
			ref={rootRef}
			className="fixed inset-0 z-[9999] cursor-default select-none"
			role="alert"
			aria-live="assertive"
		>
			<canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
			<div
				className="flex absolute inset-0 flex-col justify-center items-center px-6 text-center transition-opacity duration-1000"
				style={{ opacity: dark ? 1 : 0 }}
			>
				<p className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
					{text.title}
				</p>
				<p className="mt-2 text-sm text-white/60">{text.sub}</p>
			</div>
		</div>,
		document.body,
	);
}
