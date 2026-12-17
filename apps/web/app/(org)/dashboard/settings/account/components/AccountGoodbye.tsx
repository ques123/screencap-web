"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type GoodbyeOutcome = "pending" | "deleted" | "drill" | "failed";

type Vec = { x: number; y: number };

const ART = "/screencap/goodbye/";
const SPRITES = [
	"missile",
	"fireball-1",
	"fireball-2",
	"fireball-late",
	"smoke",
	"sparks",
	"cracks",
] as const;
type SpriteName = (typeof SPRITES)[number];
type Art = Partial<Record<SpriteName, HTMLImageElement>>;

const FINAL_LAUNCH = 2900;
const FINAL_FLIGHT = 800;
const SHATTER_DELAY = 380;
const TEXT_AFTER = 1500;
const LEAVE_DELETED = 9800;
const LEAVE_DRILL = 8800;

type Rocket = {
	from: Vec;
	ctrl: Vec;
	to: Vec;
	launchAt: number;
	flight: number;
	len: number;
	done: boolean;
	lastPuff: number;
	final: boolean;
};

type Fx = {
	img: SpriteName;
	x: number;
	y: number;
	at: number;
	dur: number;
	s0: number;
	s1: number;
	rot: number;
	spin: number;
	add: boolean;
	peak: number;
	vx: number;
	vy: number;
};

type Decal = { x: number; y: number; size: number; rot: number; at: number };

type Ember = {
	x: number;
	y: number;
	vx: number;
	vy: number;
	life: number;
	max: number;
	r: number;
};

type Shard = {
	el: HTMLDivElement;
	vx: number;
	vy: number;
	x: number;
	y: number;
	rz: number;
	rx: number;
	ry: number;
	sz: number;
	sx: number;
	sy: number;
	delay: number;
};

function rand(a: number, b: number) {
	return a + Math.random() * (b - a);
}

function loadArt(): Promise<Art> {
	const art: Art = {};
	const all = SPRITES.map(
		(name) =>
			new Promise<void>((resolve) => {
				const img = new Image();
				img.decoding = "async";
				img.onload = () => {
					art[name] = img;
					resolve();
				};
				img.onerror = () => resolve();
				img.src = `${ART}${name}.webp`;
			}),
	);
	return Promise.race([
		Promise.all(all).then(() => art),
		new Promise<Art>((r) => setTimeout(() => r(art), 2500)),
	]);
}

let artPromise: Promise<Art> | null = null;

export function preloadGoodbyeArt(): Promise<Art> {
	artPromise ??= loadArt();
	return artPromise;
}

function edgePoint(w: number, h: number): Vec {
	const side = Math.floor(Math.random() * 3);
	if (side === 0) return { x: -80, y: rand(h * 0.3, h + 40) };
	if (side === 1) return { x: w + 80, y: rand(h * 0.3, h + 40) };
	return { x: rand(-40, w + 40), y: h + 80 };
}

function makeRocket(
	w: number,
	h: number,
	to: Vec,
	launchAt: number,
	flight: number,
	len: number,
	final = false,
): Rocket {
	const from = edgePoint(w, h);
	const ctrl = {
		x: (from.x + to.x) / 2 + rand(-0.25, 0.25) * w,
		y: Math.min(from.y, to.y) - rand(0.05, 0.25) * h,
	};
	return {
		from,
		ctrl,
		to,
		launchAt,
		flight,
		len,
		done: false,
		lastPuff: 0,
		final,
	};
}

function planRockets(w: number, h: number, focus: Vec | null): Rocket[] {
	const count = Math.round(Math.min(10, Math.max(6, (w * h) / 160000)));
	const rockets: Rocket[] = [];
	for (let i = 0; i < count; i++) {
		const launchAt = 350 + (i / count) * 2300 + rand(-100, 100);
		const to = { x: rand(w * 0.1, w * 0.9), y: rand(h * 0.12, h * 0.82) };
		rockets.push(
			makeRocket(w, h, to, launchAt, rand(650, 950), rand(130, 170)),
		);
	}
	const target = focus ?? { x: w / 2, y: h / 2 };
	rockets.push(makeRocket(w, h, target, FINAL_LAUNCH, FINAL_FLIGHT, 240, true));
	return rockets;
}

function bezier(r: Rocket, p: number): Vec {
	const u = 1 - p;
	return {
		x: u * u * r.from.x + 2 * u * p * r.ctrl.x + p * p * r.to.x,
		y: u * u * r.from.y + 2 * u * p * r.ctrl.y + p * p * r.to.y,
	};
}

function breakPattern(c: Vec, w: number, h: number) {
	const n = 8;
	const step = (Math.PI * 2) / n;
	const start = rand(0, step);
	const angles: number[] = [];
	for (let i = 0; i < n; i++)
		angles.push(start + i * step + rand(-step * 0.3, step * 0.3));
	const rings = [rand(70, 120), rand(230, 340), Math.hypot(w, h) * 1.2];
	const radius = rings.map((r, j) =>
		angles.map(() => (j === rings.length - 1 ? r : r * rand(0.8, 1.2))),
	);
	const pt = (i: number, j: number): Vec => {
		const a = angles[i % n] as number;
		const r = (radius[j] as number[])[i % n] as number;
		return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
	};
	const inner: Vec[][] = [];
	const outer: Vec[][] = [];
	for (let i = 0; i < n; i++) {
		inner.push([c, pt(i, 0), pt(i + 1, 0)]);
		for (let j = 0; j < rings.length - 1; j++)
			outer.push([pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)]);
	}
	return { inner, outer };
}

function centroid(poly: Vec[]): Vec {
	let x = 0;
	let y = 0;
	for (const p of poly) {
		x += p.x;
		y += p.y;
	}
	return { x: x / poly.length, y: y / poly.length };
}

// Each shard is a clipped copy of the live page, so the real dashboard breaks apart. Inner scroll
// positions are copied over because a fresh clone starts scrolled to the top.
function clonePage(page: HTMLElement[], host: HTMLElement) {
	const frame = document.createElement("div");
	frame.className = document.body.className;
	frame.style.cssText = `position:absolute;left:0;top:${-window.scrollY}px;width:${document.documentElement.clientWidth}px;pointer-events:none;`;
	for (const el of page) {
		const copy = el.cloneNode(true) as HTMLElement;
		copy.style.visibility = "visible";
		copy.style.transform = "none";
		copy.style.filter = "none";
		copy.style.transition = "none";
		copy.removeAttribute("id");
		frame.appendChild(copy);
	}
	host.appendChild(frame);
	page.forEach((el, k) => {
		const copy = frame.children[k] as HTMLElement | undefined;
		if (!copy) return;
		const from = el.querySelectorAll<HTMLElement>("*");
		const to = copy.querySelectorAll<HTMLElement>("*");
		for (let i = 0; i < from.length; i++) {
			const a = from[i] as HTMLElement;
			const b = to[i];
			if (b && (a.scrollTop || a.scrollLeft)) {
				b.scrollTop = a.scrollTop;
				b.scrollLeft = a.scrollLeft;
			}
		}
	});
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
	const rootRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const shardsRef = useRef<HTMLDivElement>(null);
	const outcomeRef = useRef(outcome);
	const leaveRef = useRef(onLeave);
	const [broken, setBroken] = useState(false);
	const [showText, setShowText] = useState(false);
	const [reduced] = useState(
		() =>
			typeof window !== "undefined" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches,
	);
	outcomeRef.current = outcome;
	leaveRef.current = onLeave;

	useEffect(() => {
		const canvas = canvasRef.current;
		const shardHost = shardsRef.current;
		const ctx = canvas?.getContext("2d");
		if (!canvas || !ctx || !shardHost) return;
		let cancelled = false;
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

		const livePage = () =>
			Array.from(document.body.children).filter(
				(el): el is HTMLElement =>
					el instanceof HTMLElement &&
					el.isConnected &&
					el !== rootRef.current &&
					el.tagName !== "SCRIPT" &&
					el.getAttribute("role") !== "dialog" &&
					!el.hasAttribute("data-radix-focus-guard") &&
					!el.hasAttribute("data-aria-hidden-overlay"),
			);
		const page = livePage();
		const remember = (el: HTMLElement) => ({
			transform: el.style.transform,
			filter: el.style.filter,
			transition: el.style.transition,
			visibility: el.style.visibility,
		});
		const saved = page.map(remember);
		const restorePage = () =>
			page.forEach((el, i) => {
				const s = saved[i];
				if (!s) return;
				el.style.transform = s.transform;
				el.style.filter = s.filter;
				el.style.transition = s.transition;
				el.style.visibility = s.visibility;
			});
		const dimPage = (filter: string, ms: number) => {
			for (const el of page) {
				el.style.transition = `filter ${ms}ms ease-out`;
				el.style.filter = filter;
			}
		};

		let raf = 0;
		let art: Art = {};
		const rockets: Rocket[] = [];
		const fx: Fx[] = [];
		const decals: Decal[] = [];
		const embers: Ember[] = [];
		const shards: Shard[] = [];
		let cracks: Vec[][] = [];
		let crackAt = 0;
		let shatterAt = Number.POSITIVE_INFINITY;
		let shattered = false;
		let textAt = Number.POSITIVE_INFINITY;
		let flashAt = Number.NEGATIVE_INFINITY;
		let shake = 0;
		let start = 0;
		let last = 0;
		let settledAt = 0;
		let left = false;

		const spawn = (
			img: SpriteName,
			x: number,
			y: number,
			t: number,
			o: Partial<Fx>,
		) =>
			fx.push({
				img,
				x,
				y,
				at: t,
				dur: 800,
				s0: 0.3,
				s1: 1,
				rot: rand(0, Math.PI * 2),
				spin: rand(-0.6, 0.6),
				add: true,
				peak: 1,
				vx: 0,
				vy: 0,
				...o,
			});

		const impact = (x: number, y: number, t: number, big: boolean) => {
			const k = big ? 2.2 : rand(0.8, 1.15);
			spawn(Math.random() < 0.5 ? "fireball-1" : "fireball-2", x, y, t, {
				dur: 700 * (big ? 1.4 : 1),
				s0: 90 * k,
				s1: 330 * k,
			});
			spawn("sparks", x, y, t, { dur: 420, s0: 120 * k, s1: 420 * k });
			spawn("fireball-late", x, y - 10, t + 160, {
				dur: 1800,
				s0: 160 * k,
				s1: 380 * k,
				add: false,
				peak: 0.92,
				vy: -18,
				spin: rand(-0.15, 0.15),
			});
			if (big || Math.random() < 0.45)
				decals.push({
					x,
					y,
					size: (big ? 560 : rand(260, 380)) * (w < 700 ? 0.7 : 1),
					rot: rand(0, Math.PI * 2),
					at: t,
				});
			shake = Math.min(26, shake + (big ? 22 : 9));
		};

		const shatter = (c: Vec, t: number) => {
			shattered = true;
			const now = livePage();
			for (const el of now)
				if (!page.includes(el)) {
					page.push(el);
					saved.push(remember(el));
				}
			const visible = now;
			const { inner, outer } = breakPattern(c, w, h);
			for (const poly of outer) {
				const el = document.createElement("div");
				const clip = poly
					.map((p) => `${p.x.toFixed(1)}px ${p.y.toFixed(1)}px`)
					.join(",");
				const m = centroid(poly);
				el.style.cssText = `position:absolute;inset:0;overflow:hidden;clip-path:polygon(${clip});will-change:transform,opacity;backface-visibility:hidden;transform-origin:${m.x}px ${m.y}px;`;
				clonePage(visible, el);
				shardHost.appendChild(el);
				const dx = m.x - c.x;
				const dy = m.y - c.y;
				const d = Math.max(1, Math.hypot(dx, dy));
				const push = rand(160, 420) * (1 - Math.min(0.6, d / 2000));
				shards.push({
					el,
					vx: (dx / d) * push + rand(-40, 40),
					vy: (dy / d) * push - rand(60, 200),
					x: 0,
					y: 0,
					rz: 0,
					rx: 0,
					ry: 0,
					sz: rand(-70, 70),
					sx: rand(-120, 120),
					sy: rand(-120, 120),
					delay: Math.min(260, d / 7),
				});
			}
			for (const poly of inner) {
				const m = centroid(poly);
				spawn("smoke", m.x, m.y, t, {
					dur: 1400,
					s0: 60,
					s1: 220,
					add: false,
					peak: 0.5,
				});
			}
			for (const el of page) el.style.visibility = "hidden";
			impact(c.x, c.y, t, true);
			spawn("fireball-1", c.x, c.y, t + 60, {
				dur: 1300,
				s0: 260,
				s1: Math.max(w, h) * 1.1,
			});
			flashAt = t;
			decals.length = 0;
			cracks = [];
			setBroken(true);
			textAt = t + TEXT_AFTER;
		};

		const drawSprite = (
			name: SpriteName,
			x: number,
			y: number,
			size: number,
			rot: number,
			alpha: number,
			add: boolean,
		) => {
			const img = art[name];
			if (!img || alpha <= 0.01 || size <= 1) return;
			ctx.save();
			ctx.globalAlpha = Math.min(1, alpha);
			ctx.globalCompositeOperation = add ? "lighter" : "source-over";
			ctx.translate(x, y);
			ctx.rotate(rot);
			const hgt = (size * img.height) / img.width;
			ctx.drawImage(img, -size / 2, -hgt / 2, size, hgt);
			ctx.restore();
		};

		const frame = (now: number) => {
			if (cancelled) return;
			const t = now - start;
			const dt = Math.min(0.05, (now - last) / 1000);
			last = now;
			ctx.clearRect(0, 0, w, h);

			for (const r of rockets) {
				if (r.done || t < r.launchAt) continue;
				const raw = Math.min(1, (t - r.launchAt) / r.flight);
				const p = raw ** 1.35;
				const pos = bezier(r, p);
				const ahead = bezier(r, Math.min(1, p + 0.01));
				const ang = Math.atan2(ahead.y - pos.y, ahead.x - pos.x) || 0;
				const tail = {
					x: pos.x - Math.cos(ang) * r.len,
					y: pos.y - Math.sin(ang) * r.len,
				};
				if (t - r.lastPuff > 14) {
					r.lastPuff = t;
					spawn("smoke", tail.x, tail.y, t, {
						dur: rand(900, 1500),
						s0: r.len * 0.12,
						s1: r.len * rand(0.5, 0.75),
						add: false,
						peak: 0.38,
						vx: rand(-12, 12),
						vy: rand(-20, -4),
						spin: rand(-0.8, 0.8),
					});
				}
				drawSprite(
					"fireball-1",
					tail.x,
					tail.y,
					r.len * rand(0.32, 0.42),
					rand(0, 6),
					0.9,
					true,
				);
				drawSprite(
					"missile",
					(pos.x + tail.x) / 2,
					(pos.y + tail.y) / 2,
					r.len,
					ang,
					1,
					false,
				);
				if (raw >= 1) {
					r.done = true;
					impact(r.to.x, r.to.y, t, r.final);
					if (r.final) {
						crackAt = t;
						cracks = breakPattern(r.to, w, h).outer;
						shatterAt = t + SHATTER_DELAY;
						dimPage("brightness(0.32) saturate(0.7)", 300);
					}
				}
			}

			if (!shattered && t >= shatterAt) {
				const fin = rockets.find((r) => r.final);
				shatter(fin ? fin.to : { x: w / 2, y: h / 2 }, t);
			}

			for (const d of decals) {
				const a = Math.min(1, (t - d.at) / 90) * 0.6;
				drawSprite("cracks", d.x, d.y, d.size, d.rot, a, false);
			}
			if (cracks.length && !shattered) {
				const k = Math.min(1, (t - crackAt) / 120);
				ctx.save();
				ctx.strokeStyle = `rgba(255,255,255,${0.6 * k})`;
				ctx.shadowColor = "rgba(255,255,255,0.9)";
				ctx.shadowBlur = 6;
				ctx.lineWidth = 1.1;
				for (const poly of cracks) {
					ctx.beginPath();
					poly.forEach((p, i) => {
						if (i) ctx.lineTo(p.x, p.y);
						else ctx.moveTo(p.x, p.y);
					});
					ctx.closePath();
					ctx.stroke();
				}
				ctx.restore();
			}

			for (let i = fx.length - 1; i >= 0; i--) {
				const f = fx[i] as Fx;
				const age = t - f.at;
				if (age < 0) continue;
				if (age > f.dur) {
					fx.splice(i, 1);
					continue;
				}
				const k = age / f.dur;
				const ease = 1 - (1 - k) ** 3;
				f.x += f.vx * dt;
				f.y += f.vy * dt;
				drawSprite(
					f.img,
					f.x,
					f.y,
					f.s0 + (f.s1 - f.s0) * ease,
					f.rot + f.spin * (age / 1000),
					f.peak * Math.min(1, k / 0.08) * (1 - k ** 1.6),
					f.add,
				);
			}

			const since = t - flashAt;
			if (since >= 0 && since < 700) {
				const a = since < 80 ? since / 80 : 1 - (since - 80) / 620;
				ctx.fillStyle = `rgba(255,236,200,${Math.max(0, a) * 0.85})`;
				ctx.fillRect(0, 0, w, h);
			}

			if (shattered) {
				for (const s of shards) {
					const age = (t - shatterAt - s.delay) / 1000;
					if (age <= 0) continue;
					s.vy += 1500 * dt;
					s.x += s.vx * dt;
					s.y += s.vy * dt;
					s.rz += s.sz * dt;
					s.rx += s.sx * dt;
					s.ry += s.sy * dt;
					s.el.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0) rotateX(${s.rx.toFixed(1)}deg) rotateY(${s.ry.toFixed(1)}deg) rotate(${s.rz.toFixed(1)}deg)`;
					s.el.style.opacity = String(
						Math.max(0, 1 - Math.max(0, age - 0.9) / 0.6),
					);
				}
				if (Math.random() < 0.8)
					embers.push({
						x: rand(0, w),
						y: h + 8,
						vx: rand(-12, 12),
						vy: rand(-80, -30),
						life: 0,
						max: rand(3, 7),
						r: rand(0.8, 2.2),
					});
			}
			ctx.globalCompositeOperation = "lighter";
			for (let i = embers.length - 1; i >= 0; i--) {
				const e = embers[i] as Ember;
				e.life += dt;
				if (e.life > e.max) {
					embers.splice(i, 1);
					continue;
				}
				e.vx += rand(-25, 25) * dt;
				e.x += e.vx * dt;
				e.y += e.vy * dt;
				const k = e.life / e.max;
				const f = 0.55 + Math.random() * 0.45;
				ctx.fillStyle = `rgba(255,${130 + f * 70},60,${(1 - k) * f})`;
				ctx.beginPath();
				ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalCompositeOperation = "source-over";

			shake *= 0.88;
			const move =
				shake > 0.4
					? `translate(${rand(-shake, shake).toFixed(1)}px,${rand(-shake, shake).toFixed(1)}px)`
					: "";
			if (!shattered) for (const el of page) el.style.transform = move;
			else shardHost.style.transform = move;

			if (t >= textAt) setShowText(true);
			const o = outcomeRef.current;
			const settled = o === "deleted" || o === "drill";
			if (settled && !settledAt) settledAt = now;
			if (t >= textAt && settled && !left) {
				const hold = o === "deleted" ? LEAVE_DELETED : LEAVE_DRILL;
				if (t >= hold && now - Math.max(settledAt, start + textAt) >= 2200) {
					left = true;
					leaveRef.current(o);
				}
			}
			raf = requestAnimationFrame(frame);
		};

		const begin = (loaded: Art) => {
			if (cancelled) return;
			art = loaded;
			start = performance.now();
			last = start;
			if (reduced) {
				for (const el of page) el.style.visibility = "hidden";
				setBroken(true);
				shattered = true;
				shatterAt = 0;
				textAt = 0;
			} else {
				rockets.push(...planRockets(w, h, focus));
				dimPage("brightness(0.42) saturate(0.8)", 700);
			}
			raf = requestAnimationFrame(frame);
		};
		if (reduced) begin({});
		else {
			dimPage("brightness(0.42) saturate(0.8)", 700);
			preloadGoodbyeArt().then(begin);
		}

		return () => {
			cancelled = true;
			cancelAnimationFrame(raf);
			window.removeEventListener("resize", resize);
			restorePage();
			shardHost.replaceChildren();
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
			className="overflow-hidden fixed inset-0 cursor-default select-none z-[9999]"
			role="alert"
			aria-live="assertive"
		>
			<div
				className="absolute inset-0 bg-[#0b0908] transition-opacity duration-700"
				style={{ opacity: broken ? 1 : 0 }}
			>
				{/* biome-ignore lint/performance/noImgElement: decorative backdrop on a fixed overlay */}
				<img
					src={`${ART}backdrop.webp`}
					alt=""
					className="object-cover absolute inset-0 w-full h-full"
					style={{
						transition: "transform 9s ease-out",
						transform: broken ? "scale(1)" : "scale(1.08)",
					}}
				/>
			</div>
			<div
				ref={shardsRef}
				className="absolute inset-0"
				style={{ perspective: "1400px", filter: "brightness(0.42)" }}
			/>
			<canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
			<div
				className="flex absolute inset-0 flex-col justify-center items-center px-6 text-center transition-opacity duration-1000"
				style={{ opacity: showText ? 1 : 0 }}
			>
				<p className="text-2xl font-semibold tracking-tight text-white sm:text-4xl [text-shadow:0_2px_24px_rgba(0,0,0,0.8)]">
					{text.title}
				</p>
				<p className="mt-3 text-sm text-white/70 sm:text-base">{text.sub}</p>
			</div>
		</div>,
		document.body,
	);
}
