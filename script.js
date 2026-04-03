// ══════════════════════════════════════════════
//  VELVET ROAST — Zero-Lag Animation Engine (FINAL)
// ══════════════════════════════════════════════

(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    const canvas = $('#heroCanvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    const loadingScreen = $('.loading-screen');
    const header = $('.header');
    const heroSection = $('.hero');
    const heroGlow = $('.hero-glow-orb');
    const lightRays = $('.hero-light-rays');
    const heroReflection = $('.hero-reflection');
    const particlesEl = $('.particles-container');
    const heroText1 = $('#heroLine1');
    const heroText2 = $('#heroLine2');
    const heroCta = $('#heroCta');
    const scrollIndicator = $('.scroll-indicator');
    const cursorGlow = $('#cursorGlow');
    const cursorDot = $('#cursorDot');

    const TOTAL_FRAMES = 110;
    const FINAL_FRAME = 99;
    const ANIMATION_SCROLL_END = 0.85;
    const FRAME_PATH = 'sequence 1/ezgif-frame-';
    const INITIAL_PRELOAD = 30;
    const AHEAD_BUFFER = 10;
    const BEHIND_BUFFER = 3;

    const TEXT_SHOW_START = 0.05;
    const TEXT_SHOW_END = 0.25;
    const TEXT_HIDE_START = 0.60;

    const DEBUG = false;

    const frameCache = new Map();
    const MAX_CACHE_SIZE = 20;
    const loadingSlots = new Set();
    const MAX_CONCURRENT = 8;

    let isLoaded = false;
    let mouseX = 0, mouseY = 0;
    let cursorX = 0, cursorY = 0;
    let lastFrameIndex = 0;
    let scrollDirection = 1;

    function resizeCanvas() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = window.innerWidth * dpr;
        canvas.height = window.innerHeight * dpr;
        canvas.style.width = window.innerWidth + 'px';
        canvas.style.height = window.innerHeight + 'px';
        ctx.scale(dpr, dpr);
    }

    function getFilename(index) {
        return `${FRAME_PATH}${(index + 1).toString().padStart(3, '0')}.png`;
    }

    function preloadFrame(index) {
        if (index < 0 || index > FINAL_FRAME) return Promise.resolve(null);
        if (frameCache.has(index)) return Promise.resolve(frameCache.get(index));
        if (loadingSlots.size >= MAX_CONCURRENT && !loadingSlots.has(index)) return Promise.resolve(null);

        loadingSlots.add(index);

        return new Promise((resolve) => {
            const img = new Image();
            img.decoding = 'async';
            img.src = getFilename(index);

            if (img.complete) {
                handleLoad(index, img, resolve);
            } else {
                img.onload = () => handleLoad(index, img, resolve);
                img.onerror = () => {
                    loadingSlots.delete(index);
                    resolve(null);
                };
            }
        });
    }

    function handleLoad(index, img, resolve) {
        // Enforce cache limit
        if (frameCache.size >= MAX_CACHE_SIZE) {
            // Find furthest frame to evict
            let furthestIndex = -1;
            let maxDist = -1;
            for (const key of frameCache.keys()) {
                const dist = Math.abs(key - lastFrameIndex);
                if (dist > maxDist) {
                    maxDist = dist;
                    furthestIndex = key;
                }
            }
            if (furthestIndex !== -1) frameCache.delete(furthestIndex);
        }

        frameCache.set(index, img);
        loadingSlots.delete(index);

        if (DEBUG) console.log(`Frame loaded: ${index}. Cache size: ${frameCache.size}`);

        resolve(img);
    }

    function showLoadingComplete() {
        setTimeout(() => {
            loadingScreen.classList.add('hidden');
            canvas.classList.add('visible');

            setTimeout(() => {
                heroGlow.classList.add('visible');
                lightRays.classList.add('visible');
                heroReflection.classList.add('visible');
                particlesEl.classList.add('visible');
            }, 600);
        }, 400);
    }

    function getClosestAvailableFrame(targetIndex) {
        const clampedTarget = Math.min(FINAL_FRAME, Math.max(0, targetIndex));
        let closest = -1;
        let minDist = Infinity;

        for (const [index, img] of frameCache.entries()) {
            const dist = Math.abs(index - clampedTarget);
            if (dist < minDist) {
                minDist = dist;
                closest = index;
            }
        }

        if (closest === -1 && frameCache.has(FINAL_FRAME)) {
            return FINAL_FRAME;
        }
        return closest;
    }

    function drawFrame(img) {
        if (!img) return;

        const w = window.innerWidth;
        const h = window.innerHeight;

        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, w, h);

        const scale = Math.max(w / img.width, h / img.height);
        const x = (w - img.width * scale) / 2;
        const y = (h - img.height * scale) / 2;

        ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
    }

    function preloadAhead(fromIndex, ahead) {
        const indices = [];
        for (let i = 1; i <= ahead; i++) {
            const idx = fromIndex + i;
            if (idx <= FINAL_FRAME && !frameCache.has(idx) && !loadingSlots.has(idx)) {
                indices.push(idx);
            }
        }

        for (let i = 0; i < Math.min(5, indices.length); i++) {
            preloadFrame(indices[i]);
        }
    }

    function preloadBehind(fromIndex, behind) {
        const indices = [];
        for (let i = 1; i <= behind; i++) {
            const idx = fromIndex - i;
            if (idx >= 0 && !frameCache.has(idx) && !loadingSlots.has(idx)) {
                indices.push(idx);
            }
        }

        for (let i = 0; i < Math.min(3, indices.length); i++) {
            preloadFrame(indices[i]);
        }
    }

    async function initialBulkPreload() {
        const batch = [];
        // Preload first few frames as requested
        for (let i = 0; i < Math.min(5, FINAL_FRAME + 1); i++) {
            batch.push(preloadFrame(i));
        }

        await Promise.all(batch);

        requestIdleCallback(() => {
            const remaining = [];
            for (let i = INITIAL_PRELOAD; i <= FINAL_FRAME; i++) {
                remaining.push(preloadFrame(i));
            }

            const chunk = (arr, size) => {
                const results = [];
                while (arr.length) {
                    results.push(arr.splice(0, size).map(p => p.catch(() => null)));
                }
                return results;
            };

            const batches = chunk(remaining, 6);
            let delay = 100;

            batches.forEach(batch => {
                setTimeout(() => {
                    batch.forEach(p => p && p.catch(() => null));
                }, delay);
                delay += 50;
            });
        }, { timeout: 2000 });
    }

    function getScrollProgress() {
        const max = heroSection.offsetHeight - window.innerHeight;
        return Math.min(Math.max(window.scrollY / max, 0), 1);
    }

    function easeOutCubic(t) {
        return 1 - Math.pow(1 - t, 3);
    }

    function easeOutQuad(t) {
        return 1 - (1 - t) * (1 - t);
    }

    function getTextOpacity(progress) {
        if (progress <= 0) return 0;
        if (progress >= 1) return 0;

        if (progress < TEXT_SHOW_START) {
            return 0;
        } else if (progress < TEXT_SHOW_END) {
            const t = (progress - TEXT_SHOW_START) / (TEXT_SHOW_END - TEXT_SHOW_START);
            return easeOutCubic(t);
        } else if (progress < TEXT_HIDE_START) {
            return 1;
        } else {
            const t = (progress - TEXT_HIDE_START) / (1 - TEXT_HIDE_START);
            return Math.max(0, 1 - easeOutCubic(t));
        }
    }

    function getTextTransform(progress) {
        if (progress <= 0) return 50;
        if (progress >= 1) return 50;

        if (progress < TEXT_SHOW_START) {
            return 50;
        } else if (progress < TEXT_SHOW_END) {
            const t = (progress - TEXT_SHOW_START) / (TEXT_SHOW_END - TEXT_SHOW_START);
            return 50 * (1 - easeOutCubic(t));
        } else if (progress < TEXT_HIDE_START) {
            return 0;
        } else {
            const t = (progress - TEXT_HIDE_START) / (1 - TEXT_HIDE_START);
            return Math.min(50, 50 * easeOutCubic(t));
        }
    }

    function updateTextVisibility(progress) {
        const opacity = getTextOpacity(progress);
        const translateY = getTextTransform(progress);

        if (heroText1) {
            heroText1.style.opacity = opacity;
            heroText1.style.transform = `translateY(${translateY}px)`;
            heroText1.style.filter = opacity < 0.5 ? `blur(${15 * (1 - opacity * 2)}px)` : 'blur(0px)';
        }

        if (heroText2) {
            const delay = 0.03;
            const delayedProgress = Math.max(0, progress - delay);
            const delayedOpacity = getTextOpacity(delayedProgress);
            const delayedTranslate = getTextTransform(delayedProgress);

            heroText2.style.opacity = delayedOpacity;
            heroText2.style.transform = `translateY(${delayedTranslate}px)`;
            heroText2.style.filter = delayedOpacity < 0.5 ? `blur(${15 * (1 - delayedOpacity * 2)}px)` : 'blur(0px)';
        }

        if (heroCta) {
            const delay = 0.06;
            const delayedProgress = Math.max(0, progress - delay);
            const delayedOpacity = getTextOpacity(delayedProgress);
            const delayedTranslate = getTextTransform(delayedProgress);

            heroCta.style.opacity = delayedOpacity;
            heroCta.style.transform = `translateY(${delayedTranslate}px)`;
        }
    }

    function updateHero() {
        const progress = getScrollProgress();
        let eased;

        if (progress >= ANIMATION_SCROLL_END) {
            eased = 1;
        } else {
            eased = easeOutCubic(progress / ANIMATION_SCROLL_END);
        }

        const rawFrame = eased * FINAL_FRAME;
        const currentFrameIndex = Math.min(FINAL_FRAME, Math.max(0, Math.round(rawFrame)));

        if (DEBUG) {
            console.log(`Scroll: ${window.scrollY.toFixed(0)}, Progress: ${progress.toFixed(3)}, RawFrame: ${rawFrame.toFixed(1)}, Frame: ${currentFrameIndex}`);
        }

        if (currentFrameIndex > lastFrameIndex) {
            scrollDirection = 1;
        } else if (currentFrameIndex < lastFrameIndex) {
            scrollDirection = -1;
        }
        lastFrameIndex = currentFrameIndex;

        if (scrollDirection > 0) {
            preloadAhead(currentFrameIndex, AHEAD_BUFFER);
        } else if (scrollDirection < 0) {
            preloadBehind(currentFrameIndex, BEHIND_BUFFER);
        }

        const zoom = 1 + progress * 0.06;
        canvas.style.transform = `scale(${zoom})`;

        heroGlow.style.opacity = Math.max(0, 0.12 - progress * 0.1);

        updateTextVisibility(progress);

        if (scrollIndicator) {
            scrollIndicator.classList.toggle('hidden', progress > 0.03);
        }

        header.classList.toggle('solid', window.scrollY > 60);

        const heroSticky = $('.hero-sticky');
        if (heroSticky) {
            const heroBottom = heroSection.offsetTop + heroSection.offsetHeight;
            if (window.scrollY + window.innerHeight > heroBottom) {
                heroSticky.style.opacity = Math.max(0, 1 - (window.scrollY + window.innerHeight - heroBottom) / (window.innerHeight * 0.5));
            } else {
                heroSticky.style.opacity = '1';
            }
        }

        return currentFrameIndex;
    }

    function renderLoop() {
        if (isLoaded) {
            const progress = getScrollProgress();
            let frameIndex;

            if (progress >= ANIMATION_SCROLL_END) {
                frameIndex = FINAL_FRAME;
            } else {
                const eased = easeOutCubic(progress / ANIMATION_SCROLL_END);
                frameIndex = Math.min(FINAL_FRAME, Math.max(0, Math.round(eased * FINAL_FRAME)));
            }

            let frame = frameCache.get(frameIndex);
            if (!frame) {
                const available = getClosestAvailableFrame(frameIndex);
                if (available >= 0) {
                    frame = frameCache.get(available);
                } else if (frameCache.has(FINAL_FRAME)) {
                    frame = frameCache.get(FINAL_FRAME);
                }
            }

            if (frame) {
                drawFrame(frame);
            }
        }
        requestAnimationFrame(renderLoop);
    }

    let ticking = false;
    function onScroll() {
        if (!ticking) {
            requestAnimationFrame(() => {
                updateHero();
                ticking = false;
            });
            ticking = true;
        }
    }

    function initCursor() {
        if (window.innerWidth <= 900) return;

        document.addEventListener('mousemove', (e) => {
            mouseX = e.clientX;
            mouseY = e.clientY;
        });

        $$('a, button').forEach(el => {
            el.addEventListener('mouseenter', () => cursorDot.classList.add('hover'));
            el.addEventListener('mouseleave', () => cursorDot.classList.remove('hover'));
        });

        function animateCursor() {
            cursorX += (mouseX - cursorX) * 0.15;
            cursorY += (mouseY - cursorY) * 0.15;

            cursorGlow.style.left = cursorX + 'px';
            cursorGlow.style.top = cursorY + 'px';
            cursorDot.style.left = mouseX + 'px';
            cursorDot.style.top = mouseY + 'px';

            requestAnimationFrame(animateCursor);
        }
        animateCursor();
    }

    function createParticles() {
        for (let i = 0; i < 30; i++) {
            const p = document.createElement('div');
            p.className = 'particle';
            p.style.left = Math.random() * 100 + '%';
            p.style.animationDelay = Math.random() * 20 + 's';
            p.style.animationDuration = (18 + Math.random() * 14) + 's';
            p.style.width = (1 + Math.random() * 2) + 'px';
            p.style.height = p.style.width;
            p.style.opacity = 0.15 + Math.random() * 0.35;
            particlesEl.appendChild(p);
        }
    }

    function initWowSection() {
        const wowInner = $('#wowInner');
        if (!wowInner) return;

        for (let i = 0; i < 12; i++) {
            const bean = document.createElement('div');
            bean.className = 'floating-bean';
            bean.style.left = (5 + Math.random() * 90) + '%';
            bean.style.top = (5 + Math.random() * 90) + '%';
            const dur = 18 + Math.random() * 15;
            const delay = Math.random() * 10;
            const scale = 0.3 + Math.random() * 0.7;
            bean.style.animation = `floatBean ${dur}s ${delay}s infinite ease-in-out`;
            bean.style.transform = `scale(${scale})`;
            wowInner.appendChild(bean);
        }

        const obs = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    setTimeout(() => $('#wow1').classList.add('visible'), 200);
                    setTimeout(() => $('#wow2').classList.add('visible'), 600);
                    setTimeout(() => $('#wow3').classList.add('visible'), 1000);
                }
            });
        }, { threshold: 0.3 });
        obs.observe(wowInner);
    }

    const beanStyle = document.createElement('style');
    beanStyle.textContent = `
        @keyframes floatBean {
            0%, 100% { transform: translateY(0) rotate(0deg); }
            25% { transform: translateY(-50px) rotate(90deg); }
            50% { transform: translateY(10px) rotate(180deg); }
            75% { transform: translateY(-30px) rotate(270deg); }
        }
    `;
    document.head.appendChild(beanStyle);

    function initSectionAnimations() {
        const observer = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('visible');
                }
            });
        }, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });

        $$('.product-card, .section-header, .testimonial-card').forEach(el => {
            observer.observe(el);
        });

        $$('.section-header').forEach(el => {
            el.style.opacity = '0';
            el.style.transform = 'translateY(35px)';
            el.style.transition = 'all 0.9s cubic-bezier(0.16, 1, 0.3, 1)';
        });

        $$('.product-card').forEach((el, i) => {
            el.style.transitionDelay = (i * 0.15) + 's';
        });
    }

    const visibleStyles = document.createElement('style');
    visibleStyles.textContent = `
        .section-header.visible { opacity: 1 !important; transform: translateY(0) !important; }
    `;
    document.head.appendChild(visibleStyles);

    function initMobileSlider() {
        if (window.innerWidth > 600) return;

        const grid = $('.products-grid');
        const dotsContainer = $('#sliderDots');
        if (!grid) return;

        const cards = Array.from($$('.product-card'));
        const dots = dotsContainer ? Array.from(dotsContainer.querySelectorAll('.slider-dot')) : [];

        function updateDots() {
            const scrollLeft = grid.scrollLeft;
            const cardWidth = cards[0].offsetWidth + cards[0].offsetLeft * 2;
            const currentIndex = Math.round(scrollLeft / (cardWidth - cards[0].offsetLeft * 2));

            dots.forEach((dot, i) => {
                dot.classList.toggle('active', i === currentIndex);
            });
        }

        grid.addEventListener('scroll', () => {
            requestAnimationFrame(updateDots);
        }, { passive: true });

        dots.forEach((dot, i) => {
            dot.addEventListener('click', () => {
                const cardWidth = cards[0].offsetWidth + cards[0].offsetLeft * 2;
                grid.scrollTo({
                    left: i * (cardWidth - cards[0].offsetLeft * 2),
                    behavior: 'smooth'
                });
            });
        });

        updateDots();
    }

    function initMagneticButtons() {
        if (window.innerWidth <= 900) return;

        $$('.btn-order, .hero-cta-btn, .cta-glow-btn').forEach(btn => {
            btn.addEventListener('mousemove', (e) => {
                const rect = btn.getBoundingClientRect();
                const x = e.clientX - rect.left - rect.width / 2;
                const y = e.clientY - rect.top - rect.height / 2;
                btn.style.transform = `translate(${x * 0.15}px, ${y * 0.15}px)`;
            });
            btn.addEventListener('mouseleave', () => {
                btn.style.transform = '';
            });
        });
    }

    function initParallax() {
        if (window.innerWidth <= 900) return;

        document.addEventListener('mousemove', (e) => {
            const x = (e.clientX / window.innerWidth - 0.5) * 2;
            const y = (e.clientY / window.innerHeight - 0.5) * 2;

            if (heroGlow) {
                heroGlow.style.transform = `translate(calc(-50% + ${x * 15}px), calc(-50% + ${y * 15}px))`;
            }
        });
    }

    let cartCount = 0;
    function initCart() {
        $$('.product-add-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                cartCount++;
                const badge = $('.cart-badge');
                if (badge) badge.textContent = cartCount;

                const original = btn.textContent;
                btn.textContent = 'Added ✓';
                btn.style.background = 'var(--gold)';
                btn.style.color = 'var(--black)';
                setTimeout(() => {
                    btn.textContent = original;
                    btn.style.background = '';
                    btn.style.color = '';
                }, 1200);
            });
        });
    }

    function initSmoothLinks() {
        $$('a[href^="#"]').forEach(a => {
            a.addEventListener('click', (e) => {
                const target = document.querySelector(a.getAttribute('href'));
                if (target) {
                    e.preventDefault();
                    target.scrollIntoView({ behavior: 'smooth' });
                }
            });
        });
    }

    function debounce(fn, ms) {
        let t;
        return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
    }

    function initTextStyles() {
        const textStyle = document.createElement('style');
        textStyle.textContent = `
            #heroLine1, #heroLine2, #heroCta {
                transition: opacity 0.08s linear, transform 0.08s linear;
            }
        `;
        document.head.appendChild(textStyle);
    }

    async function init() {
        initTextStyles();

        resizeCanvas();
        createParticles();
        initCursor();
        initSmoothLinks();

        window.addEventListener('resize', debounce(() => {
            resizeCanvas();
        }, 100));

        window.addEventListener('scroll', onScroll, { passive: true });

        renderLoop();

        await initialBulkPreload();

        isLoaded = true;

        const progress = getScrollProgress();
        let frameIndex;

        if (progress >= ANIMATION_SCROLL_END) {
            frameIndex = FINAL_FRAME;
        } else {
            const eased = easeOutCubic(progress / ANIMATION_SCROLL_END);
            frameIndex = Math.min(FINAL_FRAME, Math.max(0, Math.round(eased * FINAL_FRAME)));
        }

        if (frameCache.has(frameIndex)) {
            drawFrame(frameCache.get(frameIndex));
        } else {
            const available = getClosestAvailableFrame(frameIndex);
            if (available >= 0) {
                drawFrame(frameCache.get(available));
            } else if (frameCache.has(FINAL_FRAME)) {
                drawFrame(frameCache.get(FINAL_FRAME));
            }
        }

        showLoadingComplete();
        updateHero();

        initWowSection();
        initSectionAnimations();
        initMobileSlider();
        initMagneticButtons();
        initParallax();
        initCart();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
